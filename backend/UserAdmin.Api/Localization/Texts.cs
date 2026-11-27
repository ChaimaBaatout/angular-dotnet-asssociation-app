using System.Globalization;
using Microsoft.Extensions.Localization;

namespace UserAdmin.Api.Localization;

public static class Languages
{
    public const string French = "fr";
    public const string English = "en";

    /// <summary>For accounts an administrator creates. People who sign up get the language they signed up in.</summary>
    public const string Default = French;

    public static readonly IReadOnlyList<string> All = [French, English];

    /// <summary>The language of the current request, taken from its Accept-Language header.</summary>
    public static string Current =>
        CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == French ? French : English;
}

/// <summary>
/// Translations of the API's messages. The English text is the key, so a message without a translation is still
/// readable. Messages with values use string.Format placeholders, formatted in the request's culture.
/// </summary>
public static class Texts
{
    public static string T(string english) => Translate(english, Languages.Current);

    public static string T(string english, params object[] args) =>
        string.Format(CultureInfo.CurrentCulture, T(english), args);

    public static string Translate(string english, string language) =>
        language == Languages.French && French.TryGetValue(english, out var french) ? french : english;

    private static readonly Dictionary<string, string> French = new()
    {
        // Sign-in and account
        ["Invalid email or password. Accounts are locked for 15 minutes after repeated failed attempts."] =
            "E-mail ou mot de passe incorrect. Après plusieurs échecs, le compte est bloqué pendant 15 minutes.",
        ["This link is invalid or has expired. Request a new one."] =
            "Ce lien n'est pas valide ou a expiré. Demandez-en un nouveau.",
        ["This QR code is not valid or has expired."] = "Ce code QR n'est pas valide ou a expiré.",
        ["The current password is incorrect."] = "Le mot de passe actuel est incorrect.",
        ["The new password must be different from the current one."] =
            "Le nouveau mot de passe doit être différent de l'actuel.",
        ["Replace your temporary password first."] = "Remplacez d'abord votre mot de passe temporaire.",
        ["Enter a valid phone number."] = "Saisissez un numéro de téléphone valide.",

        // Users
        ["You cannot deactivate your own account."] = "Vous ne pouvez pas désactiver votre propre compte.",
        ["You cannot change your own profile."] = "Vous ne pouvez pas changer votre propre profil.",
        ["Use the change password form for your own account."] =
            "Pour votre propre compte, utilisez le formulaire de changement de mot de passe.",
        ["You cannot delete your own account."] = "Vous ne pouvez pas supprimer votre propre compte.",
        ["This user has permissions you do not hold, so you cannot manage them."] =
            "Cet utilisateur a des permissions que vous n'avez pas, vous ne pouvez donc pas le gérer.",
        ["This profile does not exist."] = "Ce profil n'existe pas.",
        ["This profile has permissions you do not hold, so you cannot assign it."] =
            "Ce profil comporte des permissions que vous n'avez pas, vous ne pouvez donc pas l'attribuer.",
        ["A user with this email already exists."] = "Un utilisateur avec cet e-mail existe déjà.",

        // Profiles
        ["System profiles cannot be changed."] = "Les profils système ne peuvent pas être modifiés.",
        ["System profiles cannot be deleted."] = "Les profils système ne peuvent pas être supprimés.",
        ["This profile is given to people who sign up, so it cannot be deleted."] =
            "Ce profil est attribué aux personnes qui s'inscrivent, il ne peut donc pas être supprimé.",
        ["This profile is assigned to users. Move them to another profile first."] =
            "Ce profil est attribué à des utilisateurs. Attribuez-leur d'abord un autre profil.",
        ["Unknown permissions: {0}."] = "Permissions inconnues\u00a0: {0}.",
        ["You can only manage permissions you hold yourself."] =
            "Vous ne pouvez gérer que les permissions que vous avez vous-même.",
        ["A profile with this name already exists."] = "Un profil portant ce nom existe déjà.",

        // Permission catalog
        ["Users"] = "Utilisateurs",
        ["Profiles"] = "Profils",
        ["Articles"] = "Articles",
        ["Suppliers"] = "Fournisseurs",
        ["Customers"] = "Clients",
        ["Orders"] = "Commandes",
        ["Purchases"] = "Achats",
        ["Inventory"] = "Inventaire",
        ["Dashboards"] = "Tableaux de bord",
        ["Delivery notes"] = "Bons de livraison",
        ["Invoices"] = "Factures",
        ["View and print delivery notes"] = "Voir et imprimer les bons de livraison",
        ["Create, edit and delete delivery notes"] = "Créer, modifier et supprimer des bons de livraison",
        ["View and print invoices and return invoices"] = "Voir et imprimer les factures et les factures de retour",
        ["Create and delete invoices and return invoices, and record their payments"] =
            "Créer et supprimer des factures et des factures de retour, et enregistrer leurs paiements",
        ["View users"] = "Voir les utilisateurs",
        ["Create, edit and delete users"] = "Créer, modifier et supprimer des utilisateurs",
        ["View profiles"] = "Voir les profils",
        ["Create, edit and delete profiles"] = "Créer, modifier et supprimer des profils",
        ["View articles and stock"] = "Voir les articles et le stock",
        ["Create, edit and delete articles"] = "Créer, modifier et supprimer des articles",
        ["View suppliers"] = "Voir les fournisseurs",
        ["Create, edit and delete suppliers"] = "Créer, modifier et supprimer des fournisseurs",
        ["View customers"] = "Voir les clients",
        ["Create, edit and delete customers"] = "Créer, modifier et supprimer des clients",
        ["View and print orders"] = "Voir et imprimer les commandes",
        ["Create, edit and delete orders and record payments"] =
            "Créer, modifier et supprimer des commandes, et enregistrer les paiements",
        ["View purchases"] = "Voir les achats",
        ["View inventories"] = "Voir les inventaires",
        ["Count stock, validate and delete inventories"] =
            "Compter le stock, valider et supprimer des inventaires",
        ["View the supply dashboard, with costs and sales"] =
            "Voir le tableau de bord d'approvisionnement, avec les coûts et les ventes",
        ["Create, edit and delete purchases and record payments"] =
            "Créer, modifier et supprimer des achats, et enregistrer les paiements",

        // Articles, suppliers and customers
        ["An article with this reference already exists."] = "Un article avec cette référence existe déjà.",
        ["This supplier does not exist."] = "Ce fournisseur n'existe pas.",
        ["This article is on 1 order. Deactivate it instead."] =
            "Cet article figure sur 1 commande. Désactivez-le plutôt.",
        ["This article is on {0} orders. Deactivate it instead."] =
            "Cet article figure sur {0} commandes. Désactivez-le plutôt.",
        ["This article is on 1 purchase. Deactivate it instead."] =
            "Cet article figure sur 1 achat. Désactivez-le plutôt.",
        ["This article is on {0} purchases. Deactivate it instead."] =
            "Cet article figure sur {0} achats. Désactivez-le plutôt.",
        ["1 purchase was made from this supplier. Deactivate the supplier instead."] =
            "1 achat a été fait auprès de ce fournisseur. Désactivez plutôt le fournisseur.",
        ["{0} purchases were made from this supplier. Deactivate the supplier instead."] =
            "{0} achats ont été faits auprès de ce fournisseur. Désactivez plutôt le fournisseur.",
        ["A supplier with this name already exists."] = "Un fournisseur portant ce nom existe déjà.",
        ["1 article uses this supplier. Change its supplier, or deactivate this supplier instead."] =
            "1 article utilise ce fournisseur. Changez son fournisseur, ou désactivez plutôt ce fournisseur.",
        ["{0} articles use this supplier. Change their supplier, or deactivate this supplier instead."] =
            "{0} articles utilisent ce fournisseur. Changez leur fournisseur, ou désactivez plutôt ce fournisseur.",
        ["A customer with this name already exists."] = "Un client portant ce nom existe déjà.",
        ["1 order belongs to this customer. Deactivate the customer instead."] =
            "1 commande appartient à ce client. Désactivez plutôt le client.",
        ["{0} orders belong to this customer. Deactivate the customer instead."] =
            "{0} commandes appartiennent à ce client. Désactivez plutôt le client.",

        // Orders
        ["Add at least one article."] = "Ajoutez au moins un article.",
        ["Enter the order date."] = "Saisissez la date de la commande.",
        ["This customer does not exist."] = "Ce client n'existe pas.",
        ["An article on this order no longer exists."] = "Un article de cette commande n'existe plus.",
        ["{0} is inactive, so it cannot be added."] = "{0} est inactif, il ne peut donc pas être ajouté.",
        ["{0} is out of stock."] = "{0} est en rupture de stock.",
        ["Only 1 of {0} is in stock."] = "Il ne reste qu'un seul {0} en stock.",
        ["Only {0} of {1} are in stock."] = "Il ne reste que {0} {1} en stock.",
        ["A partial payment must be more than 0 and less than the total of {0:0.000}."] =
            "Un paiement partiel doit être supérieur à 0 et inférieur au total de {0:0.000}.",
        ["Your company"] = "Votre société",

        // Article photos
        ["An article can have up to {0} photos. Remove one first."] =
            "Un article peut avoir jusqu'à {0} photos. Supprimez-en une d'abord.",
        ["Choose a photo."] = "Choisissez une photo.",
        ["The photo is too large."] = "La photo est trop lourde.",
        ["Use a JPEG, PNG or WebP photo."] = "Utilisez une photo JPEG, PNG ou WebP.",

        // Purchases
        ["Enter the purchase date."] = "Saisissez la date de l'achat.",
        ["Choose a supplier."] = "Choisissez un fournisseur.",
        ["An article on this purchase no longer exists."] = "Un article de cet achat n'existe plus.",
        ["Only {0} of {1} are left in stock, so {2} cannot be taken back out. Some have probably been sold."] =
            "Il ne reste que {0} {1} en stock\u00a0: impossible d'en retirer {2}. Une partie a sans doute été vendue.",

        // Inventory
        ["There is already an inventory for {0}."] = "Il existe déjà un inventaire pour {0}.",
        ["This inventory is validated, so it can no longer change."] =
            "Cet inventaire est validé, il ne peut donc plus être modifié.",
        ["A validated inventory cannot be deleted, because its counts are already in stock."] =
            "Un inventaire validé ne peut pas être supprimé, car ses comptages sont déjà appliqués au stock.",
        ["Count at least one article before validating."] = "Comptez au moins un article avant de valider.",

        // Orders once delivered or invoiced
        ["{0} is on invoice {1}, so it can no longer change."] =
            "{0} figure sur la facture {1}, elle ne peut donc plus être modifiée.",
        ["{0} has delivery note {1}. Delete the delivery note to change the order."] =
            "{0} a le bon de livraison {1}. Supprimez le bon de livraison pour modifier la commande.",
        ["{0} is on invoice {1}: record the payment on the invoice."] =
            "{0} figure sur la facture {1}\u00a0: enregistrez le paiement sur la facture.",
        ["{0} is on invoice {1}, so it cannot be deleted."] =
            "{0} figure sur la facture {1}, elle ne peut donc pas être supprimée.",
        ["{0} has delivery note {1}. Delete the delivery note first."] =
            "{0} a le bon de livraison {1}. Supprimez d'abord le bon de livraison.",

        // Delivery notes
        ["This order does not exist."] = "Cette commande n'existe pas.",
        ["Enter the delivery date."] = "Saisissez la date de livraison.",
        ["{0} already has delivery note {1}."] = "{0} a déjà le bon de livraison {1}.",

        // Sales: quotes and stock
        ["Choose a quote or an order."] = "Choisissez un devis ou une commande.",
        ["{0} was turned into order {1}, so it can no longer change."] =
            "{0} a été transformé en commande {1}, il ne peut donc plus changer.",
        ["{0} was already turned into order {1}."] = "{0} a déjà été transformé en commande {1}.",
        ["{0} is already an order."] = "{0} est déjà une commande.",
        ["{0} is a quote: turn it into an order to record a payment."] =
            "{0} est un devis : transformez-le en commande pour enregistrer un paiement.",
        ["{0} is a quote. Turn it into an order to deliver it."] =
            "{0} est un devis. Transformez-le en commande pour le livrer.",
        ["{0} is a quote. Turn it into an order to invoice it."] =
            "{0} est un devis. Transformez-le en commande pour le facturer.",
        ["Articles of {0} were returned. Delete its return invoices before the delivery note."] =
            "Des articles de {0} ont été retournés. Supprimez ses factures de retour avant le bon de livraison.",
        ["An article to return is not on this invoice, or was not delivered."] =
            "Un article à retourner n'est pas sur cette facture, ou n'a pas été livré.",

        // Invoices
        ["Enter the invoice date."] = "Saisissez la date de la facture.",
        ["Choose at least one order."] = "Choisissez au moins une commande.",
        ["An order on this invoice no longer exists."] = "Une commande de cette facture n'existe plus.",
        ["{0} belongs to another customer."] = "{0} appartient à un autre client.",
        ["{0} is already on invoice {1}."] = "{0} figure déjà sur la facture {1}.",
        ["{0} has return invoices. Delete them first."] =
            "{0} a des factures de retour. Supprimez-les d'abord.",
        ["A payment was recorded on {0}, so it cannot be deleted."] =
            "Un paiement a été enregistré sur {0}, elle ne peut donc pas être supprimée.",

        // Return invoices
        ["Enter the return date."] = "Saisissez la date du retour.",
        ["This invoice does not exist."] = "Cette facture n'existe pas.",
        ["Choose at least one article to return."] = "Choisissez au moins un article à retourner.",
        ["An article to return is not on this invoice."] = "Un article à retourner ne figure pas sur cette facture.",
        ["{0} has already been returned in full."] = "{0} a déjà été entièrement retourné.",
        ["Only {0} of {1} can still be returned."] = "Seulement {0} {1} peuvent encore être retournés.",
    };
}

/// <summary>Lets validation attributes with an ErrorMessage show it in the request's language.</summary>
public class TextLocalizer : IStringLocalizer
{
    public LocalizedString this[string name] => new(name, Texts.T(name));

    public LocalizedString this[string name, params object[] arguments] => new(name, Texts.T(name, arguments));

    public IEnumerable<LocalizedString> GetAllStrings(bool includeParentCultures) => [];
}
