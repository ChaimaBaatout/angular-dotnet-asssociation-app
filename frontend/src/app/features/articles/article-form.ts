import { DatePipe } from '@angular/common';
import { Component, computed, DestroyRef, inject, input, OnInit, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { Router, RouterLink } from '@angular/router';
import { concatMap, from, last, Observable, of } from 'rxjs';
import { ArticlesApi, ContactsApi } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { applyServerErrors, errorMessage, serverErrorText } from '../../core/errors';
import { I18n, TranslatePipe } from '../../core/i18n';
import { Article, ContactOption, CURRENCY, MAX_ARTICLE_IMAGES, Permissions, SaveArticleRequest } from '../../core/models';
import { ArticlePhoto, PhotoViewer, PhotoViewerData, preparePhoto } from './photos';

/** A photo on the form: saved already, or waiting to be sent (a new article's photos, or one being uploaded). */
type PhotoTile =
  | { kind: 'saved'; id: number }
  | { kind: 'pending'; key: number; url: string; image: Blob; thumbnail: Blob; uploading: boolean };

const PRICE = [Validators.required, Validators.min(0), Validators.max(1_000_000_000), Validators.pattern(/^\d+(\.\d{1,3})?$/)];
const COUNT = [Validators.required, Validators.min(0), Validators.max(1_000_000_000), Validators.pattern(/^\d+$/)];

@Component({
  selector: 'app-article-form',
  imports: [
    DatePipe,
    ReactiveFormsModule,
    RouterLink,
    MatAutocompleteModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSlideToggleModule,
    MatButtonModule,
    MatDialogModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    ArticlePhoto,
    TranslatePipe,
  ],
  templateUrl: './article-form.html',
  styleUrl: './article-form.scss',
})
export class ArticleForm implements OnInit {
  private readonly api = inject(ArticlesApi);
  private readonly contactsApi = inject(ContactsApi);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);
  private readonly i18n = inject(I18n);
  private readonly dialog = inject(MatDialog);

  /** Route parameter; absent when creating. */
  readonly id = input<string>();

  protected readonly currency = CURRENCY;
  protected readonly maxPhotos = MAX_ARTICLE_IMAGES;
  protected readonly photos = signal<PhotoTile[]>([]);
  protected readonly photoError = signal<string | null>(null);
  protected readonly preparing = signal(false);
  protected readonly canAddPhotos = computed(
    () => this.canWrite() && !this.preparing() && this.photos().length < MAX_ARTICLE_IMAGES,
  );
  private nextKey = 0;
  protected readonly canWrite = computed(() => this.auth.can(Permissions.articlesWrite));

  protected readonly form = inject(FormBuilder).nonNullable.group({
    reference: ['', [Validators.required, Validators.maxLength(50)]],
    name: ['', [Validators.required, Validators.maxLength(200)]],
    brand: ['', Validators.maxLength(100)],
    category: ['', Validators.maxLength(100)],
    location: ['', Validators.maxLength(50)],
    supplierId: [null as number | null],
    compatibility: ['', Validators.maxLength(500)],
    description: ['', Validators.maxLength(1000)],
    purchasePrice: [0, PRICE],
    salePrice: [0, PRICE],
    quantity: [0, COUNT],
    minimumStock: [0, COUNT],
    isActive: [true],
  });
  protected readonly article = signal<Article | null>(null);
  protected readonly suppliers = signal<ContactOption[]>([]);
  protected readonly categories = signal<string[]>([]);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly loadFailed = signal(false);

  private readonly categoryText = toSignal(this.form.controls.category.valueChanges, { initialValue: '' });
  protected readonly categorySuggestions = computed(() => {
    const text = this.categoryText().trim().toLowerCase();
    return this.categories().filter((c) => c.toLowerCase().includes(text) && c.toLowerCase() !== text);
  });

  constructor() {
    // Previews of photos not sent yet are freed when leaving the page.
    inject(DestroyRef).onDestroy(() =>
      this.photos().forEach((tile) => tile.kind === 'pending' && URL.revokeObjectURL(tile.url)),
    );
  }

  ngOnInit(): void {
    this.contactsApi.supplierOptions().subscribe({
      next: (suppliers) => this.suppliers.set(suppliers),
      error: (error) => this.error.set(errorMessage(error)),
    });
    this.api.categories().subscribe((categories) => this.categories.set(categories));

    if (!this.canWrite()) this.form.disable();

    const id = this.id();
    if (!id) return;
    this.api.get(Number(id)).subscribe({
      next: (article) => {
        this.article.set(article);
        this.showSavedPhotos(article);
        this.form.reset({
          ...article,
          brand: article.brand ?? '',
          category: article.category ?? '',
          location: article.location ?? '',
          compatibility: article.compatibility ?? '',
          description: article.description ?? '',
        });
      },
      error: (error) => {
        this.loadFailed.set(true);
        this.error.set(error.status === 404 ? 'This article no longer exists.' : errorMessage(error));
      },
    });
  }

  protected save(): void {
    if (this.form.invalid || this.busy()) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    const request: SaveArticleRequest = {
      ...value,
      brand: value.brand || null,
      category: value.category || null,
      location: value.location || null,
      compatibility: value.compatibility || null,
      description: value.description || null,
    };
    const existing = this.article();

    this.busy.set(true);
    this.error.set(null);
    const save = existing ? this.api.update(existing.id, request) : this.api.create(request);
    save.subscribe({
      next: (saved) => {
        if (existing) return this.done(saved);
        // A new article's photos are sent once it exists, one after the other, in the chosen order.
        this.uploadPending(saved.id).subscribe({
          next: () => this.done(saved),
          error: (error) => {
            // The article is saved; open it so the photos can be added again.
            this.snackBar.open(
              this.i18n.t('{name} was saved, but a photo could not be sent: {reason}', {
                name: saved.reference,
                reason: this.i18n.t(serverErrorText(error)),
              }),
              undefined,
              { duration: 8000 },
            );
            void this.router.navigate(['/articles', saved.id]);
          },
        });
      },
      error: (error) => {
        this.busy.set(false);
        this.error.set(applyServerErrors(this.form, error));
      },
    });
  }

  /** Adds the chosen pictures: sent right away for a saved article, kept until it is created for a new one. */
  protected async addPhotos(files: FileList | null): Promise<void> {
    if (!files?.length || !this.canWrite()) return;
    this.photoError.set(null);
    const room = MAX_ARTICLE_IMAGES - this.photos().length;
    const chosen = Array.from(files).slice(0, room);
    if (files.length > room) {
      this.photoError.set(this.i18n.t('An article can have up to {max} photos.', { max: MAX_ARTICLE_IMAGES }));
    }

    this.preparing.set(true);
    for (const file of chosen) {
      try {
        const { image, thumbnail } = await preparePhoto(file);
        const tile: PhotoTile = {
          kind: 'pending',
          key: this.nextKey++,
          url: URL.createObjectURL(thumbnail),
          image,
          thumbnail,
          uploading: !!this.article(),
        };
        this.photos.update((tiles) => [...tiles, tile]);
        if (this.article()) this.uploadNow(tile);
      } catch {
        this.photoError.set(this.i18n.t('{name} is not a photo that can be used. Choose a JPEG, PNG or WebP picture.', { name: file.name }));
      }
    }
    this.preparing.set(false);
  }

  protected onDrop(event: DragEvent): void {
    event.preventDefault();
    void this.addPhotos(event.dataTransfer?.files ?? null);
  }

  protected makeMain(index: number): void {
    const tile = this.photos()[index];
    const article = this.article();
    if (tile.kind === 'saved' && article) {
      this.api.makeMainImage(article.id, tile.id).subscribe({
        next: (saved) => this.showSavedPhotos(saved),
        error: (error) => this.photoError.set(this.i18n.t(serverErrorText(error))),
      });
    } else {
      this.photos.update((tiles) => [tile, ...tiles.filter((_, i) => i !== index)]);
    }
  }

  protected removePhoto(index: number): void {
    const tile = this.photos()[index];
    const article = this.article();
    if (tile.kind === 'saved' && article) {
      this.api.deleteImage(article.id, tile.id).subscribe({
        next: (saved) => this.showSavedPhotos(saved),
        error: (error) => this.photoError.set(this.i18n.t(serverErrorText(error))),
      });
    } else if (tile.kind === 'pending') {
      URL.revokeObjectURL(tile.url);
      this.photos.update((tiles) => tiles.filter((_, i) => i !== index));
    }
  }

  protected viewPhoto(index: number): void {
    const saved = this.photos().filter((tile) => tile.kind === 'saved');
    const tile = this.photos()[index];
    if (tile.kind !== 'saved') return;
    const data: PhotoViewerData = {
      title: this.form.controls.name.value || this.form.controls.reference.value,
      imageIds: saved.map((t) => t.id),
      index: saved.indexOf(tile),
    };
    this.dialog.open(PhotoViewer, { data, maxWidth: '95vw' });
  }

  protected tileKey(tile: PhotoTile): string {
    return tile.kind === 'saved' ? `s${tile.id}` : `p${tile.key}`;
  }

  /** Sends one photo of a saved article; once saved, the article's photo list replaces the preview. */
  private uploadNow(tile: Extract<PhotoTile, { kind: 'pending' }>): void {
    const article = this.article()!;
    this.api.addImage(article.id, tile.image, tile.thumbnail).subscribe({
      next: (saved) => {
        URL.revokeObjectURL(tile.url);
        this.photos.update((tiles) => tiles.filter((t) => t !== tile));
        this.showSavedPhotos(saved);
      },
      error: (error) => {
        URL.revokeObjectURL(tile.url);
        this.photos.update((tiles) => tiles.filter((t) => t !== tile));
        this.photoError.set(this.i18n.t(serverErrorText(error)));
      },
    });
  }

  private uploadPending(articleId: number): Observable<unknown> {
    const pending = this.photos().filter((tile) => tile.kind === 'pending');
    if (!pending.length) return of(null);
    return from(pending).pipe(
      concatMap((tile) => this.api.addImage(articleId, tile.image, tile.thumbnail)),
      last(),
    );
  }

  private done(saved: Article): void {
    this.snackBar.open(this.i18n.t('{name} was saved.', { name: saved.reference }), undefined, { duration: 3000 });
    void this.router.navigateByUrl('/articles');
  }

  /** The saved photos in the API's order, then any still on their way. */
  private showSavedPhotos(article: Article): void {
    const uploading = this.photos().filter((tile) => tile.kind === 'pending');
    this.photos.set([...article.imageIds.map((id) => ({ kind: 'saved' as const, id })), ...uploading]);
  }
}
