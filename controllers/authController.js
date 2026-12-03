/**
 * @file authController.js
 * @description Authentification, inscriptions,
 * gestion des utilisateurs et récupération du mot de passe.
 *
 * Base de données : GestionsBoutiquesV3.
 * Notifications : EmailService / Nodemailer.
 *
 * @module Controllers/Auth
 */

"use strict";

const jwt = require("jsonwebtoken");
const crypto = require("crypto");

const UserDAL = require("../dal/userDAL");
const UserStoreDAL = require("../dal/userStoreDAL");
const EmailService = require("../services/emailService");
const asyncHandler = require("../middleware/asyncHandler");

/* =====================================================
   CONSTANTES
   ===================================================== */

const RESET_TOKEN_DURATION = "15m";
const TOKEN_ISSUER = "gestion-boutique";
const ACCESS_TOKEN_AUDIENCE = "gestion-boutique-api";
const RESET_TOKEN_AUDIENCE = "gestion-boutique-reset";

/* =====================================================
   FONCTIONS UTILITAIRES
   ===================================================== */

function sendError(res, status, message) {
  return res.status(status).json({
    success: false,
    message,
  });
}

function parseId(value) {
  if (
    value === null ||
    value === undefined ||
    value === "" ||
    typeof value === "boolean"
  ) {
    return null;
  }

  const id = Number(value);

  if (!Number.isInteger(id) || id <= 0 || id > 2147483647) {
    return null;
  }

  return id;
}

function cleanString(value) {
  if (typeof value !== "string") {
    return null;
  }

  return value.trim() || null;
}

function normalizeRole(value) {
  const role = String(value || "")
    .trim()
    .toUpperCase();

  return role === "CAISSIER" ? "CASHIER" : role;
}

function normalizeEmail(value) {
  const email = cleanString(value);

  return email ? email.toLowerCase() : null;
}

function isValidEmail(email) {
  return (
    typeof email === "string" &&
    email.length <= 100 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  );
}

function isValidPassword(password) {
  return (
    typeof password === "string" &&
    password.length >= 8 &&
    Buffer.byteLength(password, "utf8") <= 72
  );
}

function isBoolean(value) {
  return value === true || value === false;
}

/* =====================================================
   GESTION DES NOMS
   ===================================================== */

function extractNames(body = {}) {
  let vcLastName = cleanString(body.vcLastName ?? body.nom ?? body.lastName);

  let vcFirstName = cleanString(
    body.vcFirstName ?? body.prenom ?? body.firstName,
  );

  // Compatibilité avec les anciens formulaires.

  if (vcLastName && !vcFirstName) {
    const parts = vcLastName.split(/\s+/);

    vcFirstName = parts[0];

    vcLastName = parts.slice(1).join(" ") || parts[0];
  }

  return {
    vcLastName,
    vcFirstName,
  };
}

/* =====================================================
   GESTION DES SECRETS JWT
   ===================================================== */

function getAccessSecret() {
  const secret = process.env.JWT_SECRET;

  if (!secret) {
    throw new Error("JWT_SECRET doit être configuré.");
  }

  return secret;
}

function getResetSecret() {
  const secret = process.env.JWT_RESET_SECRET;

  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error(
      "JWT_RESET_SECRET doit être configuré avec un secret sécurisé.",
    );
  }

  if (secret === getAccessSecret()) {
    throw new Error(
      "Les secrets JWT de connexion et de récupération doivent être différents.",
    );
  }

  return secret;
}

/* =====================================================
   PREUVE CRYPTOGRAPHIQUE
   ===================================================== */

function createPasswordProof(user, secret, purpose) {
  if (!user?.vcPasswordHash) {
    throw new Error("Les identifiants d’authentification sont incomplets.");
  }

  const data = JSON.stringify([
    purpose,
    String(user.userId),
    user.vcPasswordHash,
    normalizeEmail(user.vcEmail),
  ]);

  return crypto.createHmac("sha256", secret).update(data).digest("hex");
}

function safeCompare(a, b) {
  if (typeof a !== "string" || typeof b !== "string") {
    return false;
  }

  const first = Buffer.from(a, "utf8");
  const second = Buffer.from(b, "utf8");

  if (first.length !== second.length) {
    return false;
  }

  return crypto.timingSafeEqual(first, second);
}

/* =====================================================
   CONTEXTE ET AUTORISATIONS
   ===================================================== */

function isSuperAdmin(context) {
  return (
    context?.capabilities?.isSuperAdmin === true &&
    context?.estEditeur === true &&
    context?.globalRole?.globalRoleCode === "SUPER_ADMIN"
  );
}

async function getAuthenticatedContext(req) {
  const userId = parseId(req.user?.userId);
  const context = req.authContext;

  if (!userId || !context?.profile?.btIsActive ||
      parseId(context.profile.userId) !== userId) {
    return null;
  }

  return context;
}

function getCompanyAssignment(context, companyId) {
  return (
    (context?.companies || []).find(
      (company) => Number(company.companyId) === Number(companyId),
    ) || null
  );
}

function getCurrentAssignment(req, context) {
  const companyId = parseId(req.user?.companyId);

  if (!companyId) {
    return null;
  }

  return getCompanyAssignment(context, companyId);
}

/* =====================================================
   RESOLUTION DU CONTEXTE DE CONNEXION
   ===================================================== */

function resolveLoginContext(context, requestedStoreId = null) {
  // Priorité au véritable rôle global.

  if (isSuperAdmin(context)) {
    return {
      companyId: null,
      storeId: null,
      roleCode: "SUPER_ADMIN",
      roleId: context.globalRole.roleId,
      estEditeur: true,
    };
  }

  const companies = context.companies || [];

  // Un utilisateur ordinaire appartient
  // à une seule entreprise.

  if (companies.length !== 1) {
    return null;
  }

  const company = companies[0];

  const roleCode = normalizeRole(company.roleCode);

  if (!["ADMIN", "MANAGER", "CASHIER"].includes(roleCode)) {
    return null;
  }

  const stores = (context.stores || []).filter(
    (store) => Number(store.companyId) === Number(company.companyId),
  );

  let selectedStore = null;

  if (requestedStoreId !== null) {
    selectedStore =
      stores.find((store) => Number(store.storeId) === requestedStoreId) ||
      null;

    if (!selectedStore) {
      return null;
    }
  } else {
    selectedStore = stores[0] || null;
  }

  // Un ADMIN peut administrer son entreprise
  // sans affectation directe à une boutique.
  //
  // Un MANAGER ou un CASHIER doit disposer
  // d'une boutique active autorisée.

  if (["MANAGER", "CASHIER"].includes(roleCode) && !selectedStore) {
    return null;
  }

  return {
    companyId: company.companyId,
    storeId: selectedStore?.storeId ?? null,
    roleCode,
    roleId: company.roleId,
    estEditeur: false,
  };
}

/* =====================================================
   GENERATION DU JWT DE CONNEXION
   ===================================================== */

function signToken(user, session) {
  const secret = getAccessSecret();

  const passwordProof = createPasswordProof(user, secret, "access");

  return jwt.sign(
    {
      userId: user.userId,
      companyId: session.companyId,
      storeId: session.storeId,
      roleCode: session.roleCode,
      roleId: session.roleId,
      estEditeur: session.estEditeur,
      tokenType: "access",
      passwordProof,
    },
    secret,
    {
      algorithm: "HS256",
      expiresIn: process.env.JWT_EXPIRES_IN || "8h",
      issuer: TOKEN_ISSUER,
      audience: ACCESS_TOKEN_AUDIENCE,
    },
  );
}

/* =====================================================
   GENERATION DU JWT DE RECUPERATION
   ===================================================== */

function signResetToken(user) {
  const secret = getResetSecret();

  return jwt.sign(
    {
      userId: user.userId,

      email: normalizeEmail(user.vcEmail),

      tokenType: "password_reset",

      passwordProof: createPasswordProof(user, secret, "password_reset"),
    },
    secret,
    {
      algorithm: "HS256",
      expiresIn: RESET_TOKEN_DURATION,
      issuer: TOKEN_ISSUER,
      audience: RESET_TOKEN_AUDIENCE,
      jwtid: crypto.randomBytes(16).toString("hex"),
    },
  );
}

/* =====================================================
   SERVICE CENTRALISE DE NOTIFICATIONS EMAIL

   Les erreurs de messagerie ne doivent jamais
   annuler une opération SQL déjà réussie.
   ===================================================== */

async function notifySafely(event, action) {
  try {
    const result = await action();

    if (result?.success === false) {
      console.error("[EMAIL] Envoi non accepté :", event);
    }
  } catch (err) {
    // Ne jamais journaliser les mots de passe,
    // les jetons ou les liens de récupération.

    console.error("[EMAIL] Échec :", event, err.code || err.name);
  }
}

/**
 * Envoie une notification à un utilisateur
 * disposant d'une adresse email valide.
 */
function notifyUser(event, user, method, extra = {}) {
  if (!isValidEmail(user?.vcEmail)) {
    return Promise.resolve();
  }

  return notifySafely(event, () =>
    EmailService[method]({
      ...extra,

      to: user.vcEmail,

      recipientName: user.vcFirstName || user.vcPrenom || "",
    }),
  );
}

/**
 * Notification de validation ou de rejet
 * d'une demande d'inscription.
 */
function notifyRegistration(result, approved, reason) {
  return notifyUser(
    "decision_inscription",

    result,

    approved ? "sendRegistrationApproved" : "sendRegistrationRejected",

    {
      companyName:
        result?.vcCompanyName || result?.vcNomEntreprise || "concernée",

      reason,
    },
  );
}

/* =====================================================
   MAPPING FRONTEND
   ===================================================== */

function mapUser(user) {
  return {
    _id: user.userId,

    userId: user.userId,

    nom:
      [user.vcFirstName, user.vcLastName].filter(Boolean).join(" ") ||
      user.vcEmail ||
      `Utilisateur ${user.userId}`,

    prenom: user.vcFirstName,

    vcLastName: user.vcLastName,

    vcFirstName: user.vcFirstName,

    email: user.vcEmail,

    telephone: user.vcPhoneNumber,

    vcPhoneNumber: user.vcPhoneNumber,

    active: user.btIsActive === true || user.btIsActive === 1,

    role: normalizeRole(user.roleCode) || null,

    roleCode: normalizeRole(user.roleCode) || null,

    companyId: user.companyId ?? null,
    vcCompanyName: user.vcCompanyName ?? null,

    storeId: user.storeId ?? null,
    vcStoreName: user.vcStoreName ?? user.boutiqueNom ?? null,
    userStoreId: user.userStoreId ?? null,
    btBoutiqueActive: user.btBoutiqueActive ?? null,
    dtLastLogin: user.dtLastLogin ?? null,

    createdAt: user.dtCreatedAt ?? null,

    dtCreatedAt: user.dtCreatedAt ?? null,

    boutique:
      user.storeId && (user.vcStoreName || user.boutiqueNom)
        ? {
            _id: user.storeId,

            nom: user.vcStoreName || user.boutiqueNom,
          }
        : null,
  };
}

/* =====================================================
   1. INSCRIPTION ADMINISTRATEUR

   OPTION B :
   - Création d'une nouvelle entreprise uniquement.
   - Aucun rattachement public à une entreprise.
   - Validation obligatoire par le SUPER_ADMIN.
   - Aucun changement obligatoire du mot de passe.
   ===================================================== */

exports.register = asyncHandler(async (req, res) => {
  const body = req.body || {};

  const { vcLastName, vcFirstName } = extractNames(body);

  const email = normalizeEmail(body.vcEmail ?? body.email);

  const telephone = cleanString(
    body.vcPhoneNumber ?? body.telephone ?? body.phone,
  );

  const companyName = cleanString(
    body.vcCompanyName ??
      body.entrepriseNom ??
      body.nomEntreprise ??
      body.vcNomEntrepriseDemandee,
  );

  /* INTERDICTION DU RATTACHEMENT PUBLIC */

  if (body.companyId != null || body.entrepriseId != null) {
    return sendError(
      res,
      400,
      "Le rattachement public à une entreprise existante est interdit.",
    );
  }

  /* VALIDATION DES INFORMATIONS PERSONNELLES */

  if (!vcLastName || !vcFirstName) {
    return sendError(res, 400, "Le nom et le prénom sont obligatoires.");
  }

  if (vcLastName.length > 50 || vcFirstName.length > 50) {
    return sendError(
      res,
      400,
      "Le nom et le prénom ne doivent pas dépasser 50 caractères.",
    );
  }

  if (!email && !telephone) {
    return sendError(res, 400, "Un email ou un téléphone est obligatoire.");
  }

  if (email && !isValidEmail(email)) {
    return sendError(res, 400, "Adresse email invalide.");
  }

  if (telephone && telephone.length > 20) {
    return sendError(
      res,
      400,
      "Le numéro de téléphone ne doit pas dépasser 20 caractères.",
    );
  }

  /* VALIDATION DU MOT DE PASSE */

  if (!isValidPassword(body.password)) {
    return sendError(
      res,
      400,
      "Le mot de passe doit contenir au moins 8 caractères et au maximum 72 octets.",
    );
  }

  /* VALIDATION DE LA NOUVELLE ENTREPRISE */

  if (!companyName) {
    return sendError(
      res,
      400,
      "Le nom de la nouvelle entreprise est obligatoire.",
    );
  }

  if (companyName.length > 60) {
    return sendError(
      res,
      400,
      "Le nom de l'entreprise ne doit pas dépasser 60 caractères.",
    );
  }

  /* ENREGISTREMENT SQL DE LA DEMANDE */

  const result = await UserDAL.requestAdminRegistration({
    vcLastName,

    vcFirstName,

    vcEmail: email,

    vcPhoneNumber: telephone,

    password: body.password,

    companyId: null,

    vcCompanyName: companyName,
  });

  /* NOTIFICATION APRES REUSSITE SQL */

  await notifyUser(
    "reception_inscription",

    result,

    "sendRegistrationReceived",

    {
      companyName:
        result?.vcCompanyName || result?.vcNomEntreprise || companyName,
    },
  );

  return res.status(201).json({
    success: true,

    message:
      "Demande envoyée avec succès. En attente de validation par le SuperAdmin.",

    data: result,
  });
});

/* =====================================================
   2. CONNEXION
   ===================================================== */

exports.login = asyncHandler(async (req, res) => {
  const body = req.body || {};

  const identifier = cleanString(
    body.identifier ?? body.email ?? body.telephone ?? body.vcPhoneNumber,
  );

  const password = body.password;

  if (!identifier || typeof password !== "string" || !password) {
    return sendError(res, 400, "Identifiant et mot de passe obligatoires.");
  }

  const user = await UserDAL.findByLoginIdentifier(identifier);

  if (!user) {
    return sendError(res, 401, "Identifiants invalides.");
  }

  // Vérifier le mot de passe avant de révéler
  // le statut du compte.

  const passwordValid = await UserDAL.comparePassword(
    password,
    user.vcPasswordHash,
  );

  if (!passwordValid) {
    return sendError(res, 401, "Identifiants invalides.");
  }

  /* COMPTE DESACTIVE OU EN ATTENTE */

  if (!user.btIsActive) {
    const pending = await UserDAL.findPendingRegistrationByUserId(user.userId);

    if (pending) {
      return res.status(403).json({
        success: false,

        code: "REGISTRATION_PENDING",

        message: "Votre inscription est en attente de validation.",
      });
    }

    return res.status(403).json({
      success: false,

      code: "ACCOUNT_DISABLED",

      message: "Votre compte est désactivé. Contactez votre administrateur.",
    });
  }

  /* CONTEXTE UTILISATEUR */

  const context = await UserDAL.getContext(user.userId);

  let requestedStoreId = null;

  if (body.storeId !== undefined && body.storeId !== null) {
    requestedStoreId = parseId(body.storeId);

    if (!requestedStoreId) {
      return sendError(res, 400, "Identifiant boutique invalide.");
    }
  }

  const session = resolveLoginContext(context, requestedStoreId);

  if (!session) {
    return sendError(
      res,
      403,
      "Aucune habilitation active ne permet cette connexion.",
    );
  }

  // Vérification supplémentaire si le mot
  // de passe a changé pendant la connexion.

  const currentUser = await UserDAL.findCredentialsById(user.userId);

  if (
    !currentUser ||
    !currentUser.btIsActive ||
    !safeCompare(currentUser.vcPasswordHash, user.vcPasswordHash)
  ) {
    return sendError(res, 401, "Veuillez recommencer la connexion.");
  }

  await UserDAL.updateLastLogin(user.userId);

  const token = signToken(currentUser, session);

  return res.json({
    success: true,

    data: {
      token,

      user: {
        userId: user.userId,
        vcLastName: user.vcLastName,
        vcFirstName: user.vcFirstName,
        vcEmail: user.vcEmail,
        vcPhoneNumber: user.vcPhoneNumber,
        companyId: session.companyId,
        storeId: session.storeId,
        roleCode: session.roleCode,
        roleId: session.roleId,
        estEditeur: session.estEditeur,
      },

      companies: context.companies,

      stores: context.stores,

      globalRole: context.globalRole,

      permissions: context.permissions,

      capabilities: context.capabilities,
    },
  });
});

/* =====================================================
   3. UTILISATEUR CONNECTE
   ===================================================== */

exports.me = asyncHandler(async (req, res) => {
  const context = await getAuthenticatedContext(req);

  if (!context) {
    return sendError(res, 401, "Compte introuvable ou désactivé.");
  }

  return res.json({
    success: true,

    data: {
      ...context,

      user: context.profile,
    },
  });
});

/* =====================================================
   4. MOT DE PASSE OUBLIE
   ===================================================== */

exports.forgotPassword = asyncHandler(async (req, res) => {
  const email = normalizeEmail(req.body?.email);

  if (!isValidEmail(email)) {
    return sendError(res, 400, "Une adresse email valide est obligatoire.");
  }

  const genericResponse = {
    success: true,

    message:
      "Si un compte actif correspond à cette adresse, un lien de réinitialisation vous sera envoyé.",
  };

  const user = await UserDAL.findByLoginIdentifier(email);

  if (!user || !user.btIsActive || normalizeEmail(user.vcEmail) !== email) {
    return res.status(200).json(genericResponse);
  }

  await notifySafely(
    "recuperation_mot_de_passe",

    async () => {
      const token = signResetToken(user);

      return EmailService.sendPasswordReset({
        to: user.vcEmail,

        recipientName: user.vcFirstName,

        token,
      });
    },
  );

  // Réponse identique pour ne pas révéler
  // l'existence d'un compte.

  return res.status(200).json(genericResponse);
});

/* =====================================================
   5. REINITIALISATION DU MOT DE PASSE
   ===================================================== */

exports.resetPassword = asyncHandler(async (req, res) => {
  const { token, newPassword, confirmPassword } = req.body || {};

  if (typeof token !== "string" || !token) {
    return sendError(res, 400, "Le jeton de réinitialisation est obligatoire.");
  }

  if (!isValidPassword(newPassword)) {
    return sendError(
      res,
      400,
      "Le mot de passe doit contenir au moins 8 caractères et au maximum 72 octets.",
    );
  }

  if (confirmPassword !== undefined && confirmPassword !== newPassword) {
    return sendError(res, 400, "Les mots de passe ne correspondent pas.");
  }

  const invalidMessage =
    "Lien invalide, expiré ou déjà utilisé. Veuillez refaire une demande.";

  const secret = getResetSecret();

  let decoded;

  try {
    decoded = jwt.verify(token, secret, {
      algorithms: ["HS256"],

      issuer: TOKEN_ISSUER,

      audience: RESET_TOKEN_AUDIENCE,
    });
  } catch (err) {
    return sendError(res, 400, invalidMessage);
  }

  if (
    decoded.tokenType !== "password_reset" ||
    !parseId(decoded.userId) ||
    !isValidEmail(decoded.email) ||
    typeof decoded.passwordProof !== "string"
  ) {
    return sendError(res, 400, invalidMessage);
  }

  const user = await UserDAL.findCredentialsById(decoded.userId);

  if (
    !user ||
    !user.btIsActive ||
    normalizeEmail(user.vcEmail) !== normalizeEmail(decoded.email)
  ) {
    return sendError(res, 400, invalidMessage);
  }

  const expectedProof = createPasswordProof(user, secret, "password_reset");

  if (!safeCompare(decoded.passwordProof, expectedProof)) {
    return sendError(res, 400, invalidMessage);
  }

  const samePassword = await UserDAL.comparePassword(
    newPassword,
    user.vcPasswordHash,
  );

  if (samePassword) {
    return sendError(
      res,
      400,
      "Le nouveau mot de passe doit être différent de l’ancien.",
    );
  }

  try {
    const result = await UserDAL.resetPassword(
      user.userId,

      user.vcEmail,

      user.vcPasswordHash,

      newPassword,
    );

    if (!result?.success) {
      return sendError(res, 400, invalidMessage);
    }

    // Notification de sécurité après
    // modification réussie du mot de passe.

    await notifyUser(
      "mot_de_passe_modifie",

      user,

      "sendPasswordChanged",
    );

    return res.status(200).json({
      success: true,

      message:
        "Mot de passe réinitialisé avec succès. Vous pouvez maintenant vous connecter.",
    });
  } catch (err) {
    if (err.sqlNumber >= 51190 && err.sqlNumber <= 51197) {
      return sendError(res, 400, invalidMessage);
    }

    throw err;
  }
});

/* =====================================================
   6. NOTIFICATIONS INTERNES

   Les routes sont conservées.
   NotificationDAL doit encore être migré
   vers GestionsBoutiquesV3.
   ===================================================== */

function notificationUnavailable(res) {
  return sendError(
    res,
    501,
    "Le module des notifications est en cours de migration.",
  );
}

exports.getNotifications = asyncHandler(async (req, res) => {
  return notificationUnavailable(res);
});

exports.getAllNotifications = asyncHandler(async (req, res) => {
  return notificationUnavailable(res);
});

exports.markNotificationRead = asyncHandler(async (req, res) => {
  return notificationUnavailable(res);
});

exports.markAllNotificationsRead = asyncHandler(async (req, res) => {
  return notificationUnavailable(res);
});

/* =====================================================
   7. LISTE DES UTILISATEURS
   ===================================================== */

exports.getUsers = asyncHandler(async (req, res) => {
  const context = await getAuthenticatedContext(req);

  if (!context) {
    return sendError(res, 401, "Authentification obligatoire.");
  }

  const demandeurId = context.profile.userId;

  let users = [];

  /* SUPER_ADMIN */

  if (isSuperAdmin(context)) {
    users = await UserDAL.listAll(demandeurId, null);

    return res.json(users.map(mapUser));
  }

  /* ADMIN */

  const assignment = getCurrentAssignment(req, context);

  const role = normalizeRole(assignment?.roleCode);

  if (role === "ADMIN") {
    users = await UserDAL.listByCompany(
      assignment.companyId,

      demandeurId,

      null,
    );

    const filteredUsers = users.filter(
      (user) => normalizeRole(user.roleCode) !== "SUPER_ADMIN",
    );

    return res.json(filteredUsers.map(mapUser));
  }

  /* MANAGER */

  if (role === "MANAGER") {
    const storeId = parseId(req.user?.storeId);
    const stores = (context.stores || []).filter(
      store => Number(store.companyId) === Number(assignment.companyId)
    );
    if (!storeId || stores.length !== 1 || Number(stores[0].storeId) !== storeId) {
      return sendError(res, 403, "Affectation boutique invalide.");
    }
    users = await UserStoreDAL.listUsers(storeId, demandeurId, null);
    return res.json(users.filter(user =>
      normalizeRole(user.roleCode) === "CASHIER" &&
      Number(user.storeId) === storeId &&
      Number(user.companyId) === Number(assignment.companyId)
    ).map(mapUser));
  }

  return sendError(res, 403, "Vous ne pouvez pas consulter cette liste.");
});

/* =====================================================
   8. INSCRIPTIONS EN ATTENTE
   ===================================================== */

exports.pendingRegistrations = asyncHandler(async (req, res) => {
  const context = await getAuthenticatedContext(req);

  if (!isSuperAdmin(context)) {
    return sendError(res, 403, "Accès réservé au SUPER_ADMIN.");
  }

  const data = await UserDAL.getPendingAdminRegistrations(
    context.profile.userId,
  );

  return res.status(200).json({
    success: true,
    data,
  });
});

/* =====================================================
   9. VALIDATION OU REJET D'UNE INSCRIPTION
   ===================================================== */

exports.processRegistration = asyncHandler(async (req, res) => {
  const context = await getAuthenticatedContext(req);

  if (!isSuperAdmin(context)) {
    return sendError(res, 403, "Accès réservé au SUPER_ADMIN.");
  }

  const inscriptionId = parseId(req.params.id);

  if (!inscriptionId) {
    return sendError(res, 400, "Identifiant inscription invalide.");
  }

  const { isApproved, rejectionReason } = req.body || {};

  if (!isBoolean(isApproved)) {
    return sendError(res, 400, "La décision doit être true ou false.");
  }

  const commentaire = cleanString(rejectionReason);

  if (!isApproved && !commentaire) {
    return sendError(res, 400, "Le motif du rejet est obligatoire.");
  }

  // SQL Server gère la création de l'entreprise,
  // l'affectation ADMIN et l'activation du compte.

  const result = await UserDAL.processAdminRegistration({
    registrationRequestId: inscriptionId,

    superAdminUserId: context.profile.userId,

    isApproved,

    vcRejectionReason: commentaire,
  });

  // Informer le demandeur de la décision.

  await notifyRegistration(result, isApproved, commentaire);

  return res.status(200).json({
    success: true,

    message: isApproved
      ? "Demande approuvée. Le compte ADMIN est actif et rattaché à son entreprise."
      : "Demande rejetée.",

    data: result,
  });
});

/* =====================================================
   10. VALIDATION D'UN UTILISATEUR
   ===================================================== */

exports.validateUser = asyncHandler(async (req, res) => {
  const context = await getAuthenticatedContext(req);

  if (!isSuperAdmin(context)) {
    return sendError(res, 403, "Accès réservé au SUPER_ADMIN.");
  }

  const userId = parseId(req.params.id);

  if (!userId) {
    return sendError(res, 400, "Identifiant utilisateur invalide.");
  }

  const pending = await UserDAL.findPendingRegistrationByUserId(userId);

  if (pending) {
    const result = await UserDAL.processAdminRegistration({
      registrationRequestId: pending.registrationRequestId,

      superAdminUserId: context.profile.userId,

      isApproved: true,

      vcRejectionReason: null,
    });

    await notifyRegistration(result, true, null);

    return res.status(200).json({
      success: true,

      message: "Inscription validée avec succès.",

      data: result,
    });
  }

  // Réactiver uniquement un utilisateur
  // déjà habilité.

  const users = await UserDAL.getDeletedUsers(context.profile.userId);

  const target = users.find((user) => Number(user.userId) === userId);

  if (!target) {
    return sendError(
      res,
      400,
      "Aucun compte désactivé et habilité ne correspond à cet utilisateur.",
    );
  }

  const result = await UserDAL.setActive(
    userId,

    true,

    context.profile.userId,
  );

  await notifyUser(
    "statut_compte",

    result,

    "sendAccountStatusChanged",

    {
      isActive: true,
    },
  );

  return res.status(200).json({
    success: true,

    message: "Utilisateur réactivé.",

    data: result,
  });
});

/* =====================================================
   11. REJET OU DESACTIVATION
   ===================================================== */

exports.rejectUser = asyncHandler(async (req, res) => {
  const context = await getAuthenticatedContext(req);

  if (!isSuperAdmin(context)) {
    return sendError(res, 403, "Accès réservé au SUPER_ADMIN.");
  }

  const userId = parseId(req.params.id);

  if (!userId) {
    return sendError(res, 400, "Identifiant utilisateur invalide.");
  }

  const pending = await UserDAL.findPendingRegistrationByUserId(userId);

  if (pending) {
    const commentaire = cleanString(req.body?.rejectionReason);

    if (!commentaire) {
      return sendError(res, 400, "Le motif du rejet est obligatoire.");
    }

    const result = await UserDAL.processAdminRegistration({
      registrationRequestId: pending.registrationRequestId,

      superAdminUserId: context.profile.userId,

      isApproved: false,

      vcRejectionReason: commentaire,
    });

    await notifyRegistration(result, false, commentaire);

    return res.status(200).json({
      success: true,

      message: "Demande rejetée.",

      data: result,
    });
  }

  // Désactivation sans suppression des données.

  const result = await UserDAL.setActive(
    userId,

    false,

    context.profile.userId,
  );

  await notifyUser(
    "statut_compte",

    result,

    "sendAccountStatusChanged",

    {
      isActive: false,
    },
  );

  return res.status(200).json({
    success: true,

    message: "Utilisateur désactivé.",

    data: result,
  });
});

/* =====================================================
   12. UTILISATEURS DESACTIVES
   ===================================================== */

exports.getDeletedUsers = asyncHandler(async (req, res) => {
  const context = await getAuthenticatedContext(req);

  if (!context) {
    return sendError(res, 401, "Authentification obligatoire.");
  }

  const demandeurId = context.profile.userId;

  let companyId = null;
  let storeId = null;

  if (!isSuperAdmin(context)) {
    const assignment = getCurrentAssignment(req, context);

    const role = normalizeRole(assignment?.roleCode);

    if (!["ADMIN", "MANAGER"].includes(role)) {
      return sendError(res, 403, "Accès non autorisé.");
    }

    companyId = assignment.companyId;

    if (role === "MANAGER") {
      storeId = parseId(req.user.storeId);

      const authorizedStore = context.stores.some(
        (store) =>
          Number(store.storeId) === storeId &&
          Number(store.companyId) === Number(companyId),
      );

      if (!storeId || !authorizedStore) {
        return sendError(res, 403, "Boutique non autorisée.");
      }
    }
  }

  const users = await UserDAL.getDeletedUsers(
    demandeurId,

    companyId,

    storeId,
  );

  return res.json(
    users.map((user) => ({
      ...mapUser(user),

      active: false,
    })),
  );
});

/* =====================================================
   13. CREATION D'UN GERANT
   ===================================================== */

exports.createManager = asyncHandler(async (req, res) => {
  const context = await getAuthenticatedContext(req);

  if (!context) {
    return sendError(res, 401, "Authentification obligatoire.");
  }

  const assignment = getCurrentAssignment(req, context);

  if (normalizeRole(assignment?.roleCode) !== "ADMIN") {
    return sendError(res, 403, "Seul un ADMIN peut créer un gérant.");
  }

  const body = req.body || {};

  const storeId = parseId(body.storeId ?? body.boutiqueId ?? body.boutique);

  if (!storeId) {
    return sendError(res, 400, "Veuillez sélectionner une boutique.");
  }

  const { vcLastName, vcFirstName } = extractNames(body);

  const email = normalizeEmail(body.vcEmail ?? body.email);

  const telephone = cleanString(body.vcPhoneNumber ?? body.telephone);

  if (!vcLastName || !vcFirstName) {
    return sendError(res, 400, "Le nom et le prénom sont obligatoires.");
  }

  if (!email && !telephone) {
    return sendError(res, 400, "Un email ou un téléphone est obligatoire.");
  }

  if (email && !isValidEmail(email)) {
    return sendError(res, 400, "Adresse email invalide.");
  }

  if (!isValidPassword(body.password)) {
    return sendError(
      res,
      400,
      "Le mot de passe doit contenir au moins 8 caractères et au maximum 72 octets.",
    );
  }

  const newManager = await UserDAL.createManagerAndAssign({
    vcLastName,

    vcFirstName,

    vcEmail: email,

    vcPhoneNumber: telephone,

    vcAddress: body.vcAddress ?? body.adresse,

    password: body.password,

    storeId,

    companyId: assignment.companyId,

    createdByUserId: context.profile.userId,
  });

  // Envoyer un email de bienvenue.
  // Aucun mot de passe n'est envoyé.

  await notifyUser(
    "creation_compte",

    newManager,

    "sendAccountCreated",

    {
      companyName:
        newManager?.vcCompanyName || assignment.vcCompanyName || "concernée",

      roleName: "gérant",
    },
  );

  return res.status(201).json({
    success: true,

    message: "Gérant créé et affecté avec succès.",

    data: newManager,
  });
});

/* =====================================================
   14. CREATION D'UN CAISSIER
   ===================================================== */

exports.createCashier = asyncHandler(async (req, res) => {
  const context = await getAuthenticatedContext(req);

  if (!context) {
    return sendError(res, 401, "Authentification obligatoire.");
  }

  const assignment = getCurrentAssignment(req, context);

  const role = normalizeRole(assignment?.roleCode);

  if (!["ADMIN", "MANAGER"].includes(role)) {
    return sendError(res, 403, "Vous ne pouvez pas créer un caissier.");
  }

  const body = req.body || {};

  const storeId = parseId(
    body.storeId ?? body.boutiqueId ?? body.boutique ?? req.user.storeId,
  );

  if (!storeId) {
    return sendError(res, 400, "Veuillez sélectionner une boutique.");
  }

  if (role === "MANAGER") {
    const authorizedStore = context.stores.some(
      (store) =>
        Number(store.storeId) === storeId &&
        Number(store.companyId) === Number(assignment.companyId),
    );

    if (!authorizedStore || Number(req.user.storeId) !== storeId) {
      return sendError(
        res,
        403,
        "Vous ne pouvez pas créer un caissier dans cette boutique.",
      );
    }
  }

  const { vcLastName, vcFirstName } = extractNames(body);

  const email = normalizeEmail(body.vcEmail ?? body.email);

  const telephone = cleanString(body.vcPhoneNumber ?? body.telephone);

  if (!vcLastName || !vcFirstName) {
    return sendError(res, 400, "Le nom et le prénom sont obligatoires.");
  }

  if (!email && !telephone) {
    return sendError(res, 400, "Un email ou un téléphone est obligatoire.");
  }

  if (email && !isValidEmail(email)) {
    return sendError(res, 400, "Adresse email invalide.");
  }

  if (!isValidPassword(body.password)) {
    return sendError(
      res,
      400,
      "Le mot de passe doit contenir au moins 8 caractères et au maximum 72 octets.",
    );
  }

  const newCashier = await UserDAL.createCashierAndAssign({
    vcLastName,

    vcFirstName,

    vcEmail: email,

    vcPhoneNumber: telephone,

    vcAddress: body.vcAddress ?? body.adresse,

    password: body.password,

    storeId,

    createdByUserId: context.profile.userId,
  });

  // Notification de bienvenue du caissier.

  await notifyUser(
    "creation_compte",

    newCashier,

    "sendAccountCreated",

    {
      companyName:
        newCashier?.vcCompanyName || assignment.vcCompanyName || "concernée",

      roleName: "caissier",
    },
  );

  return res.status(201).json({
    success: true,

    message: "Caissier créé et affecté avec succès.",

    data: newCashier,
  });
});

/* =====================================================
   15. MODIFICATION D'UN UTILISATEUR
   ===================================================== */

exports.updateUser = asyncHandler(async (req, res) => {
  const context = await getAuthenticatedContext(req);

  if (!context) {
    return sendError(res, 401, "Authentification obligatoire.");
  }

  const demandeurId = context.profile.userId;

  const userId = parseId(req.params.id);

  if (!userId) {
    return sendError(res, 400, "Identifiant utilisateur invalide.");
  }

  const body = req.body || {};

  const assignment = getCurrentAssignment(req, context);

  const role = normalizeRole(assignment?.roleCode);

  const superAdmin = isSuperAdmin(context);

  if (!superAdmin && !["ADMIN", "MANAGER"].includes(role)) {
    return sendError(res, 403, "Modification non autorisée.");
  }

  /* PROTECTION DES CHAMPS SENSIBLES */

  const forbiddenFields = [
    "userId",
    "utilisateurId",
    "companyId",
    "entrepriseId",
    "storeId",
    "boutiqueId",
    "boutique",
    "roleId",
    "roleCode",
    "role",
    "estEditeur",
    "vcPasswordHash",
    "vcMotDePasseHash",
  ];

  const forbiddenField = forbiddenFields.find((field) =>
    Object.prototype.hasOwnProperty.call(body, field),
  );

  if (forbiddenField) {
    return sendError(
      res,
      400,
      `Le champ ${forbiddenField} ne peut pas être modifié par cette route.`,
    );
  }

  // Un administrateur ne peut pas remplacer
  // directement le mot de passe d'un autre utilisateur.

  if (body.password || body.newPassword) {
    return sendError(
      res,
      400,
      "Utilisez la procédure sécurisée de récupération du mot de passe.",
    );
  }

  const active = body.active ?? body.btIsActive;

  const profileFields = [
    "nom",
    "prenom",
    "vcLastName",
    "vcFirstName",
    "email",
    "vcEmail",
    "telephone",
    "vcPhoneNumber",
    "adresse",
    "vcAddress",
  ];

  const profileRequested = profileFields.some(
    (field) => body[field] !== undefined,
  );

  const statusRequested = active !== undefined;

  if (statusRequested && !isBoolean(active)) {
    return sendError(res, 400, "Le statut doit être true ou false.");
  }

  // Séparer les opérations pour éviter
  // les mises à jour partielles.

  if (profileRequested && statusRequested) {
    return sendError(res, 400, "Modifiez le profil et le statut séparément.");
  }

  /* ACTIVATION OU DESACTIVATION */

  if (statusRequested) {
    const result = await UserDAL.setActive(
      userId,

      active,

      demandeurId,
    );

    await notifyUser(
      "statut_compte",

      result,

      "sendAccountStatusChanged",

      {
        isActive: active,
      },
    );

    return res.json({
      success: true,

      message: active ? "Utilisateur activé." : "Utilisateur désactivé.",

      data: result,
    });
  }

  /* MODIFICATION DU PROFIL */

  if (!profileRequested) {
    return sendError(res, 400, "Aucune information à modifier.");
  }

  if (!superAdmin && role === "MANAGER" && demandeurId !== userId) {
    return sendError(
      res,
      403,
      "La modification du profil d’un autre utilisateur est réservée à son administrateur autorisé.",
    );
  }

  const updateData = {};

  if (body.nom !== undefined || body.vcLastName !== undefined) {
    const names = extractNames(body);

    updateData.vcLastName = names.vcLastName;

    updateData.vcFirstName = names.vcFirstName;
  } else if (body.prenom !== undefined || body.vcFirstName !== undefined) {
    updateData.vcFirstName = cleanString(body.vcFirstName ?? body.prenom);
  }

  if (body.email !== undefined || body.vcEmail !== undefined) {
    const email = normalizeEmail(body.vcEmail ?? body.email);

    if (email && !isValidEmail(email)) {
      return sendError(res, 400, "Adresse email invalide.");
    }

    updateData.vcEmail = email;
  }

  if (body.telephone !== undefined || body.vcPhoneNumber !== undefined) {
    updateData.vcPhoneNumber = body.vcPhoneNumber ?? body.telephone;
  }

  if (body.adresse !== undefined || body.vcAddress !== undefined) {
    updateData.vcAddress = body.vcAddress ?? body.adresse;
  }

  const updated = await UserDAL.update(
    userId,

    updateData,

    null,

    demandeurId,
  );

  if (!updated) {
    return sendError(res, 404, "Utilisateur introuvable.");
  }

  return res.json({
    success: true,

    message: "Utilisateur mis à jour avec succès.",

    data: updated,
  });
});
