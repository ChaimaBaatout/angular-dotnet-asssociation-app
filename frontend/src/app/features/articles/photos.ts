import { Component, computed, effect, inject, Injectable, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { Observable, shareReplay, map, finalize } from 'rxjs';
import { ArticlesApi } from '../../core/api';
import { TranslatePipe } from '../../core/i18n';

/** Longest side of a stored photo, and of its small copy for lists, in pixels. */
const PHOTO_SIZE = 1200;
const THUMBNAIL_SIZE = 400;

/** What the API refuses above; the resized photos stay far below it. */
const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;

/**
 * Resizes a picture in the browser before it is sent, so uploads stay small and photos straight from a phone camera
 * (often 5 MB or more) are fine. The camera's rotation is applied. WebP is used when the browser can write it, JPEG
 * otherwise. Transparent areas become white.
 */
async function resize(file: Blob, maxSide: number, quality: number): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const encode = (type: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  const webp = await encode('image/webp');
  // Browsers that cannot write WebP hand back a PNG instead, which is much larger.
  if (webp && webp.type === 'image/webp') return webp;
  const jpeg = await encode('image/jpeg');
  if (!jpeg) throw new Error('The photo could not be read.');
  return jpeg;
}

/** The photo and its small copy, ready to upload. Throws when the file is not a picture the browser can read. */
export async function preparePhoto(file: File): Promise<{ image: Blob; thumbnail: Blob }> {
  if (!file.type.startsWith('image/')) throw new Error('not an image');
  const image = await resize(file, PHOTO_SIZE, 0.85);
  if (image.size > MAX_UPLOAD_BYTES) throw new Error('too large');
  return { image, thumbnail: await resize(file, THUMBNAIL_SIZE, 0.8) };
}

/**
 * Photos as object URLs, fetched once per page visit with the sign-in token. The most recent ones are kept so going
 * back to a page of articles does not load them again.
 */
@Injectable({ providedIn: 'root' })
export class ArticlePhotos {
  private readonly api = inject(ArticlesApi);
  private readonly cache = new Map<string, Observable<string>>();
  private readonly urls = new Map<string, string>();
  private static readonly KEEP = 300;

  url(imageId: number, thumbnail: boolean): Observable<string> {
    const key = `${imageId}:${thumbnail ? 's' : 'l'}`;
    let url$ = this.cache.get(key);
    if (!url$) {
      url$ = this.api.image(imageId, thumbnail).pipe(
        map((blob) => {
          const url = URL.createObjectURL(blob);
          this.urls.set(key, url);
          this.trim();
          return url;
        }),
        // A failed load is forgotten, so the next visit tries again.
        finalize(() => {
          if (!this.urls.has(key)) this.cache.delete(key);
        }),
        shareReplay(1),
      );
      this.cache.set(key, url$);
    }
    return url$;
  }

  private trim(): void {
    while (this.urls.size > ArticlePhotos.KEEP) {
      const [oldest, url] = this.urls.entries().next().value!;
      this.urls.delete(oldest);
      this.cache.delete(oldest);
      URL.revokeObjectURL(url);
    }
  }
}

/** An article photo, or a neutral placeholder when there is none or it cannot load. */
@Component({
  selector: 'app-article-photo',
  imports: [MatIconModule],
  template: `
    @if (src(); as url) {
      <img [src]="url" [alt]="alt()" (error)="failed.set(true)" />
    } @else {
      <span class="placeholder" [class.loading]="loading()" role="img" [attr.aria-label]="alt() || null">
        <mat-icon aria-hidden="true">{{ imageId() == null || failed() ? 'image_not_supported' : 'image' }}</mat-icon>
      </span>
    }
  `,
  styles: `
    :host {
      display: block;
      overflow: hidden;
      background: var(--mat-sys-surface-container-highest);
    }

    img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: contain;
      background: #fff;
    }

    .placeholder {
      display: grid;
      place-items: center;
      width: 100%;
      height: 100%;
      color: var(--mat-sys-on-surface-variant);
      opacity: 0.6;

      .mat-icon {
        width: 40%;
        height: 40%;
        max-width: 48px;
        max-height: 48px;
        font-size: min(48px, 100%);
      }

      &.loading .mat-icon {
        opacity: 0.4;
      }
    }
  `,
})
export class ArticlePhoto {
  private readonly photos = inject(ArticlePhotos);

  readonly imageId = input<number | null | undefined>(null);
  readonly thumbnail = input(true);
  /** Empty when the photo only illustrates text shown next to it. */
  readonly alt = input('');

  protected readonly failed = signal(false);
  private readonly url = signal<string | null>(null);
  protected readonly loading = computed(() => this.imageId() != null && !this.url() && !this.failed());
  protected readonly src = computed(() => (this.failed() ? null : this.url()));

  constructor() {
    effect((onCleanup) => {
      const id = this.imageId();
      const thumbnail = this.thumbnail();
      this.url.set(null);
      this.failed.set(false);
      if (id == null) return;
      const subscription = this.photos.url(id, thumbnail).subscribe({
        next: (url) => this.url.set(url),
        error: () => this.failed.set(true),
      });
      onCleanup(() => subscription.unsubscribe());
    });
  }
}

export interface PhotoViewerData {
  title: string;
  imageIds: number[];
  index: number;
}

/** The article's photos at full size, one at a time, with arrows (and the keyboard's) to go through them. */
@Component({
  selector: 'app-photo-viewer',
  imports: [MatDialogModule, MatButtonModule, MatIconModule, ArticlePhoto, TranslatePipe],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <mat-dialog-content (keydown.arrowLeft)="move(-1)" (keydown.arrowRight)="move(1)">
      <app-article-photo class="large" [imageId]="data.imageIds[index()]" [thumbnail]="false" [alt]="data.title" />
      @if (data.imageIds.length > 1) {
        <div class="nav">
          <button matIconButton type="button" [attr.aria-label]="'Previous photo' | t" (click)="move(-1)">
            <mat-icon>chevron_left</mat-icon>
          </button>
          <span aria-live="polite">{{ '{n} of {count}' | t: { n: index() + 1, count: data.imageIds.length } }}</span>
          <button matIconButton type="button" [attr.aria-label]="'Next photo' | t" (click)="move(1)">
            <mat-icon>chevron_right</mat-icon>
          </button>
        </div>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button matButton mat-dialog-close cdkFocusInitial>{{ 'Close' | t }}</button>
    </mat-dialog-actions>
  `,
  styles: `
    .large {
      width: min(80vw, 720px);
      aspect-ratio: 4 / 3;
      max-height: 65vh;
      border-radius: 8px;
    }

    .nav {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 12px;
      margin-top: 8px;
    }
  `,
})
export class PhotoViewer {
  protected readonly data = inject<PhotoViewerData>(MAT_DIALOG_DATA);
  protected readonly index = signal(this.data.index);

  protected move(step: number): void {
    const count = this.data.imageIds.length;
    this.index.update((i) => (i + step + count) % count);
  }
}
