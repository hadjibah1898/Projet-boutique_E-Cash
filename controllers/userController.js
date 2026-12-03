
/**
 * @file userController.js
 * @description Gestion des utilisateurs, profils,
 * statuts, affectations et notifications email.
 *
 * Base de données : GestionsBoutiquesV3.
 * Notifications : EmailService / Nodemailer.
 *
 * @module Controllers/User
 */

'use strict';

const UserDAL = require('../dal/userDAL');
const EmailService = require('../services/emailService');
const asyncHandler = require('../middleware/asyncHandler');

/* =====================================================
   FONCTIONS UTILITAIRES
   ===================================================== */

/**
 * Convertit une valeur en identifiant SQL valide.
 */
function parseId(value) {
    if (
        value === null ||
        value === undefined ||
        value === '' ||
        typeof value === 'boolean'
    ) {
        return null;
    }

    const id = Number(value);

    if (
        !Number.isInteger(id) ||
        id <= 0 ||
        id > 2147483647
    ) {
        return null;
    }

    return id;
}

/**
 * Normalise les codes de rôle.
 */
function normalizeRole(roleCode) {
    const role = String(roleCode || '')
        .trim()
        .toUpperCase();

    return role === 'CAISSIER'
        ? 'CASHIER'
        : role;
}

/**
 * Retourne une réponse d'erreur.
 */
function sendError(res, status, message) {
    return res.status(status).json({
        success: false,
        message
    });
}

/**
 * Vérifie la validité d'une adresse email.
 */
function isValidEmail(email) {
    return (
        typeof email === 'string' &&
        email.length <= 100 &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    );
}

/**
 * Charge les habilitations réelles de l'utilisateur.
 *
 * Les informations sensibles ne sont pas déterminées
 * uniquement à partir du contenu du JWT.
 */
async function getAuthenticatedContext(req) {
    const userId = parseId(req.user?.userId);
    const context = req.authContext;

    // Réutiliser le contexte validé par protect, sans nouvel appel SQL.
    if (
        !userId ||
        !context?.profile ||
        parseId(context.profile.userId) !== userId ||
        !context.profile.btIsActive
    ) {
        return null;
    }

    return context;
}

/**
 * Vérifie si l'utilisateur possède réellement
 * une habilitation SUPER_ADMIN.
 */
function isSuperAdmin(context) {
    return (
        context?.capabilities?.isSuperAdmin === true &&
        context?.estEditeur === true &&
        context?.globalRole?.globalRoleCode === 'SUPER_ADMIN'
    );
}

/**
 * Récupère l'affectation active à une entreprise.
 */
function getCompanyAssignment(context, companyId) {
    return (context?.companies || []).find(
        company =>
            Number(company.companyId) ===
            Number(companyId)
    ) || null;
}

/* =====================================================
   GESTION CENTRALISEE DES NOTIFICATIONS EMAIL
   ===================================================== */

/**
 * Exécute un envoi sans compromettre une opération
 * métier déjà enregistrée dans SQL Server.
 */
async function notifySafely(event, action) {
    try {

        const result = await action();

        if (result?.success === false) {
            console.error(
                '[EMAIL] Envoi non accepté :',
                event
            );
        }

    } catch (err) {

        // Ne jamais journaliser les mots de passe,
        // les jetons ou les liens de récupération.

        console.error(
            '[EMAIL] Échec :',
            event,
            err.code || err.name
        );
    }
}

/**
 * Envoie une notification à un utilisateur
 * disposant d'une adresse email valide.
 */
async function notifyUser(
    event,
    user,
    method,
    extra = {}
) {
    if (!isValidEmail(user?.vcEmail)) {
        return;
    }

    await notifySafely(event, () =>
        EmailService[method]({
            ...extra,

            to: user.vcEmail,

            recipientName:
                user.vcFirstName ||
                user.vcPrenom ||
                ''
        })
    );
}

/* =====================================================
   1. CREATION D'UN CAISSIER
   ===================================================== */

exports.createCashier = asyncHandler(async (req, res) => {

    const demandeurId = parseId(req.user?.userId);

    if (!demandeurId) {
        return sendError(
            res,
            401,
            'Authentification obligatoire.'
        );
    }

    const context = await getAuthenticatedContext(req);

    if (!context) {
        return sendError(
            res,
            401,
            'Compte introuvable ou désactivé.'
        );
    }

    const companyId = parseId(req.user.companyId);

    const assignment = getCompanyAssignment(
        context,
        companyId
    );

    const roleCode = normalizeRole(
        assignment?.roleCode
    );

    /* Seuls ADMIN et MANAGER sont autorisés. */

    if (!['ADMIN', 'MANAGER'].includes(roleCode)) {
        return sendError(
            res,
            403,
            'Vous ne pouvez pas créer un caissier.'
        );
    }

    const body = req.body || {};

    let storeId = null;

    /* =================================================
       CAS DU MANAGER
       ================================================= */

    if (roleCode === 'MANAGER') {

        storeId = parseId(req.user.storeId);

        if (!storeId) {
            return sendError(
                res,
                403,
                'Le gérant doit être connecté à sa boutique.'
            );
        }

        // Interdire le changement de boutique
        // depuis le corps de la requête.

        if (
            body.storeId !== undefined &&
            body.storeId !== null &&
            parseId(body.storeId) !== storeId
        ) {
            return sendError(
                res,
                403,
                'Vous ne pouvez pas créer un caissier dans cette boutique.'
            );
        }

        const authorizedStore =
            context.stores.some(
                store =>
                    Number(store.storeId) === storeId &&
                    Number(store.companyId) === companyId
            );

        if (!authorizedStore) {
            return sendError(
                res,
                403,
                'Cette boutique ne vous est pas affectée.'
            );
        }
    }

    /* =================================================
       CAS DE L'ADMIN
       ================================================= */

    if (roleCode === 'ADMIN') {

        storeId = parseId(
            body.storeId ?? req.user.storeId
        );

        if (!storeId) {
            return sendError(
                res,
                400,
                'La boutique est obligatoire.'
            );
        }

        // La procédure uspCreerCaissier vérifiera
        // que la boutique appartient réellement
        // à l'entreprise de l'ADMIN.
    }

    /* =================================================
       VALIDATION DES INFORMATIONS
       ================================================= */

    if (
        typeof body.vcLastName !== 'string' ||
        !body.vcLastName.trim() ||
        typeof body.vcFirstName !== 'string' ||
        !body.vcFirstName.trim()
    ) {
        return sendError(
            res,
            400,
            'Le nom et le prénom sont obligatoires.'
        );
    }

    const email =
        typeof body.vcEmail === 'string'
            ? body.vcEmail.trim().toLowerCase() || null
            : null;

    const telephone =
        typeof body.vcPhoneNumber === 'string'
            ? body.vcPhoneNumber.trim() || null
            : null;

    if (!email && !telephone) {
        return sendError(
            res,
            400,
            'Un email ou un téléphone est obligatoire.'
        );
    }

    if (email && !isValidEmail(email)) {
        return sendError(
            res,
            400,
            'Adresse email invalide.'
        );
    }

    if (
        typeof body.password !== 'string' ||
        body.password.length < 8 ||
        Buffer.byteLength(body.password, 'utf8') > 72
    ) {
        return sendError(
            res,
            400,
            'Le mot de passe doit contenir au moins 8 caractères et au maximum 72 octets.'
        );
    }

    /* =================================================
       CREATION DU CAISSIER
       ================================================= */

    const data = await UserDAL.createCashierAndAssign({

        vcLastName: body.vcLastName,

        vcFirstName: body.vcFirstName,

        vcEmail: email,

        vcPhoneNumber: telephone,

        vcAddress: body.vcAddress,

        password: body.password,

        storeId,

        createdByUserId: demandeurId
    });

    if (!data) {
        return sendError(
            res,
            500,
            'La création du caissier a échoué.'
        );
    }

    /* =================================================
       NOTIFICATION DE BIENVENUE
       ================================================= */

    // Utiliser les informations retournées par SQL Server.
    // Aucun mot de passe n'est transmis par email.

    await notifyUser(
        'creation_caissier',

        data,

        'sendAccountCreated',

        {
            companyName:
                data.vcCompanyName ||
                data.vcNomEntreprise ||
                assignment.vcCompanyName ||
                'concernée',

            roleName: 'caissier'
        }
    );

    return res.status(201).json({
        success: true,
        message: 'Caissier créé avec succès.',
        data
    });
});

/* =====================================================
   2. MODIFICATION DE SON PROPRE PROFIL
   ===================================================== */

exports.updateMe = asyncHandler(async (req, res) => {

    const userId = parseId(req.user?.userId);

    if (!userId) {
        return sendError(
            res,
            401,
            'Authentification obligatoire.'
        );
    }

    const context = await getAuthenticatedContext(req);

    if (!context) {
        return sendError(
            res,
            401,
            'Compte introuvable ou désactivé.'
        );
    }

    const body = req.body || {};

    /* =================================================
       PROTECTION DES CHAMPS SENSIBLES
       ================================================= */

    const forbiddenFields = [
        'userId',
        'utilisateurId',
        'companyId',
        'entrepriseId',
        'storeId',
        'boutiqueId',
        'roleId',
        'roleCode',
        'vcCodeRole',
        'btIsActive',
        'btActif',
        'estEditeur',
        'vcPasswordHash',
        'vcMotDePasseHash'
    ];

    const forbiddenField = forbiddenFields.find(
        field =>
            Object.prototype.hasOwnProperty.call(
                body,
                field
            )
    );

    if (forbiddenField) {
        return sendError(
            res,
            400,
            `Le champ ${forbiddenField} ne peut pas être modifié.`
        );
    }

    /* =================================================
       CHANGEMENT VOLONTAIRE DU MOT DE PASSE
       ================================================= */

    const passwordRequested =
        body.password !== undefined ||
        body.newPassword !== undefined;

    const profileFields = [
        'vcLastName',
        'vcFirstName',
        'vcEmail',
        'vcPhoneNumber',
        'vcAddress'
    ];

    const profileRequested = profileFields.some(
        field => body[field] !== undefined
    );

    // Les deux opérations sont séparées afin
    // d'éviter une modification partielle.

    if (passwordRequested && profileRequested) {
        return sendError(
            res,
            400,
            'Modifiez votre profil et votre mot de passe séparément.'
        );
    }

    if (passwordRequested) {

        const currentPassword =
            body.currentPassword ??
            body.oldPassword;

        const newPassword =
            body.newPassword ??
            body.password;

        const confirmPassword =
            body.confirmPassword;

        if (
            typeof currentPassword !== 'string' ||
            !currentPassword
        ) {
            return sendError(
                res,
                400,
                'L’ancien mot de passe est obligatoire.'
            );
        }

        if (
            typeof newPassword !== 'string' ||
            newPassword.length < 8
        ) {
            return sendError(
                res,
                400,
                'Le nouveau mot de passe doit contenir au moins 8 caractères.'
            );
        }

        if (
            Buffer.byteLength(
                newPassword,
                'utf8'
            ) > 72
        ) {
            return sendError(
                res,
                400,
                'Le mot de passe dépasse la limite de 72 octets.'
            );
        }

        if (
            confirmPassword !== undefined &&
            newPassword !== confirmPassword
        ) {
            return sendError(
                res,
                400,
                'Les mots de passe ne correspondent pas.'
            );
        }

        /* =============================================
           MODIFICATION DU MOT DE PASSE DANS SQL SERVER
           ============================================= */

        const result = await UserDAL.changePassword(
            userId,
            currentPassword,
            newPassword
        );

        if (!result?.success) {
            return sendError(
                res,
                400,
                'La modification du mot de passe a échoué.'
            );
        }

        /* =============================================
           NOTIFICATION DE SECURITE
           ============================================= */

        // Le mot de passe a déjà été modifié.
        // Un échec de messagerie ne doit pas annuler
        // cette opération.

        await notifySafely(
            'modification_mot_de_passe',

            async () => {

                const user = await UserDAL.findById(
                    userId
                );

                if (!isValidEmail(user?.vcEmail)) {
                    return;
                }

                return EmailService.sendPasswordChanged({

                    to: user.vcEmail,

                    recipientName:
                        user.vcFirstName || ''
                });
            }
        );

        return res.json({
            success: true,

            message:
                'Mot de passe modifié avec succès.',

            data: result
        });
    }

    /* =================================================
       MODIFICATION DU PROFIL
       ===================================================== */

    if (!profileRequested) {
        return sendError(
            res,
            400,
            'Aucune information à modifier.'
        );
    }

    if (
        body.vcEmail !== undefined &&
        body.vcEmail !== null &&
        body.vcEmail !== ''
    ) {
        if (
            typeof body.vcEmail !== 'string' ||
            !isValidEmail(body.vcEmail.trim())
        ) {
            return sendError(
                res,
                400,
                'Adresse email invalide.'
            );
        }
    }

    const data = {
        vcLastName: body.vcLastName,
        vcFirstName: body.vcFirstName,
        vcEmail: body.vcEmail,
        vcPhoneNumber: body.vcPhoneNumber,
        vcAddress: body.vcAddress
    };

    const user = await UserDAL.update(
        userId,
        data,
        null,
        userId
    );

    if (!user) {
        return sendError(
            res,
            404,
            'Utilisateur introuvable.'
        );
    }

    return res.json({
        success: true,
        message: 'Profil modifié avec succès.',
        data: user
    });
});

/* =====================================================
   3. CONSULTATION D'UN UTILISATEUR
   ===================================================== */

exports.getOne = asyncHandler(async (req, res) => {

    const demandeurId = parseId(req.user?.userId);

    const utilisateurId = parseId(
        req.params.userId
    );

    if (!demandeurId) {
        return sendError(
            res,
            401,
            'Authentification obligatoire.'
        );
    }

    if (!utilisateurId) {
        return sendError(
            res,
            400,
            'Identifiant utilisateur invalide.'
        );
    }

    const context = await getAuthenticatedContext(req);

    if (!context) {
        return sendError(
            res,
            401,
            'Compte introuvable ou désactivé.'
        );
    }

    /* =================================================
       CAS 1 : CONSULTATION DE SON PROPRE PROFIL
       ================================================= */

    if (demandeurId === utilisateurId) {
        return res.json({
            success: true,
            data: context.profile
        });
    }

    /* =================================================
       CAS 2 : SUPER_ADMIN
       ================================================= */

    if (isSuperAdmin(context)) {

        const user = await UserDAL.findById(
            utilisateurId
        );

        if (!user) {
            return sendError(
                res,
                404,
                'Utilisateur introuvable.'
            );
        }

        return res.json({
            success: true,
            data: user
        });
    }

    /* =================================================
       CAS 3 : ADMIN
       ================================================= */

    const companyId = parseId(req.user.companyId);

    const assignment = getCompanyAssignment(
        context,
        companyId
    );

    const roleCode = normalizeRole(
        assignment?.roleCode
    );

    if (roleCode === 'ADMIN') {

        // La procédure SQL vérifie les droits
        // du demandeur sur cette entreprise.

        const users = await UserDAL.listByCompany(
            companyId,
            demandeurId,
            null
        );

        const user = users.find(
            item =>
                Number(item.userId) === utilisateurId
        );

        if (!user) {
            return sendError(
                res,
                404,
                'Utilisateur introuvable.'
            );
        }

        return res.json({
            success: true,
            data: user
        });
    }

    /* =================================================
       CAS 4 : MANAGER

       Consultation limitée aux caissiers affectés
       à sa boutique active.
       ================================================= */

    if (roleCode === 'MANAGER') {

        const storeId = parseId(req.user.storeId);

        const authorizedStore =
            context.stores.some(
                store =>
                    Number(store.storeId) === storeId &&
                    Number(store.companyId) === companyId
            );

        if (!storeId || !authorizedStore) {
            return sendError(
                res,
                403,
                'Vous ne gérez pas cette boutique.'
            );
        }

        const target = await UserDAL.findById(
            utilisateurId
        );

        if (!target) {
            return sendError(
                res,
                404,
                'Utilisateur introuvable.'
            );
        }

        // Les comptes désactivés ne peuvent pas
        // utiliser uspObtenirContexteUtilisateur.

        if (!target.btIsActive) {

            const disabledUsers =
                await UserDAL.getDeletedUsers(
                    demandeurId,
                    companyId,
                    storeId
                );

            const disabledUser = disabledUsers.find(
                item =>
                    Number(item.userId) === utilisateurId
            );

            if (!disabledUser) {
                return sendError(
                    res,
                    404,
                    'Utilisateur introuvable.'
                );
            }

            return res.json({
                success: true,
                data: disabledUser
            });
        }

        const targetContext =
            await UserDAL.getContext(utilisateurId);

        const targetAssignment =
            getCompanyAssignment(
                targetContext,
                companyId
            );

        const targetRole = normalizeRole(
            targetAssignment?.roleCode
        );

        const sameStore =
            targetContext.stores.some(
                store =>
                    Number(store.storeId) === storeId &&
                    Number(store.companyId) === companyId
            );

        if (
            targetRole !== 'CASHIER' ||
            !sameStore ||
            isSuperAdmin(targetContext)
        ) {
            return sendError(
                res,
                404,
                'Utilisateur introuvable.'
            );
        }

        return res.json({
            success: true,
            data: targetContext.profile
        });
    }

    /* =================================================
       CAS 5 : CAISSIER OU AUTRE ROLE
       ================================================= */

    return sendError(
        res,
        403,
        'Vous ne pouvez pas consulter cet utilisateur.'
    );
});

/* =====================================================
   4. ACTIVATION / DESACTIVATION D'UN UTILISATEUR
   ===================================================== */

exports.setActive = asyncHandler(async (req, res) => {

    const demandeurId = parseId(req.user?.userId);

    const utilisateurId = parseId(
        req.params.userId
    );

    if (!demandeurId) {
        return sendError(
            res,
            401,
            'Authentification obligatoire.'
        );
    }

    if (!utilisateurId) {
        return sendError(
            res,
            400,
            'Identifiant utilisateur invalide.'
        );
    }

    const value = req.body?.btIsActive;

    /* Refuser les valeurs ambiguës. */

    if (
        value !== true &&
        value !== false &&
        value !== 1 &&
        value !== 0
    ) {
        return sendError(
            res,
            400,
            'btIsActive doit être true ou false.'
        );
    }

    const btIsActive =
        value === true || value === 1;

    /* Interdire l'auto-désactivation. */

    if (
        demandeurId === utilisateurId &&
        !btIsActive
    ) {
        return sendError(
            res,
            403,
            'Vous ne pouvez pas désactiver votre propre compte.'
        );
    }

    /*
     * uspModifierStatutUtilisateur vérifie :
     *
     * - Le statut actif du demandeur.
     * - Les habilitations SUPER_ADMIN.
     * - L'appartenance à la même entreprise.
     * - Les affectations du MANAGER.
     * - La protection du dernier SUPER_ADMIN.
     *
     * Aucune donnée utilisateur n'est supprimée.
     */

    const user = await UserDAL.setActive(
        utilisateurId,
        btIsActive,
        demandeurId
    );

    if (!user) {
        return sendError(
            res,
            404,
            'Utilisateur introuvable.'
        );
    }

    /* =================================================
       NOTIFICATION DU NOUVEAU STATUT
       ================================================= */

    await notifyUser(

        'modification_statut_utilisateur',

        user,

        'sendAccountStatusChanged',

        {
            isActive: btIsActive
        }
    );

    return res.json({
        success: true,

        message: btIsActive
            ? 'Utilisateur activé avec succès.'
            : 'Utilisateur désactivé avec succès.',

        data: user
    });
});

/* =====================================================
   5. AFFECTATION D'UN ROLE A UNE ENTREPRISE
   ===================================================== */

/**
 * Fonction temporairement indisponible.
 *
 * Les anciennes procédures d'affectation
 * ne sont pas compatibles avec V3.
 *
 * Cette route sera réactivée après la migration
 * de userCompanyDAL.js.
 */

exports.assignCompanyRole = asyncHandler(
    async (req, res) => {

        return sendError(
            res,
            501,
            'La gestion des affectations aux entreprises est en cours de migration.'
        );
    }
);

/* =====================================================
   6. AFFECTATION D'UN UTILISATEUR A UNE BOUTIQUE
   ===================================================== */

/**
 * Fonction temporairement indisponible.
 *
 * Dans V3, le rôle est porté par l'affectation
 * à l'entreprise et non par l'affectation
 * à la boutique.
 *
 * Cette route sera réactivée après la migration
 * de userStoreDAL.js.
 */

exports.assignStoreRole = asyncHandler(
    async (req, res) => {

        return sendError(
            res,
            501,
            'La gestion des affectations aux boutiques est en cours de migration.'
        );
    }
);
