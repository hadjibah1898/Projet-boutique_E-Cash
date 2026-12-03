/**
 * @file authMiddleware.js
 * @description Authentification JWT, contrôle des
 * habilitations et isolation des entreprises.
 *
 * Base de données : GestionsBoutiquesV3.
 *
 * Un seul appel SQL pour l'authentification.
 * Réutilisation du contexte authentifié dans les controllers.
 * Accès exclusif aux procédures stockées à travers UserDAL.
 *
 * @module Middleware/Auth
 */

"use strict";

const jwt = require("jsonwebtoken");
const crypto = require("crypto");

const asyncHandler = require("./asyncHandler");
const UserDAL = require("../dal/userDAL");

/* =====================================================
   CONSTANTES
   ===================================================== */

const TOKEN_ISSUER = "gestion-boutique";

const ACCESS_TOKEN_AUDIENCE = "gestion-boutique-api";

const ALLOWED_ROLES = [
  "SUPER_ADMIN",
  "ADMIN",
  "MANAGER",
  "CASHIER",
];

/* =====================================================
   FONCTIONS UTILITAIRES
   ===================================================== */

/**
 * Retourne une réponse d'erreur.
 */

function sendError(res, status, message) {
  return res.status(status).json({
    success: false,
    message,
  });
}

/**
 * Vérifie la validité d'un identifiant SQL.
 */

function parseId(value) {
  if (
    typeof value !== "number" &&
    typeof value !== "string"
  ) {
    return null;
  }

  if (
    typeof value === "string" &&
    !/^\d+$/.test(value.trim())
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
 *
 * SQL Server V3 : CAISSIER
 * Ancien frontend : CASHIER
 */

function normalizeRole(value) {
  const role = String(value || "")
    .trim()
    .toUpperCase();

  return role === "CAISSIER" ? "CASHIER" : role;
}

/**
 * Normalise une adresse email.
 */

function normalizeEmail(value) {
  if (typeof value !== "string") {
    return null;
  }

  return value.trim().toLowerCase() || null;
}

/**
 * Récupère le secret JWT.
 * Aucun secret temporaire ou par défaut.
 */

function getAccessSecret() {
  const secret = process.env.JWT_SECRET;

  if (!secret) {
    throw new Error(
      "JWT_SECRET doit être configuré."
    );
  }

  return secret;
}

/* =====================================================
   VERIFICATION CRYPTOGRAPHIQUE
   ===================================================== */

/**
 * Reconstruit la preuve cryptographique utilisée
 * dans authController.js.
 *
 * Si le mot de passe ou l'adresse email change,
 * les anciens JWT deviennent invalides.
 */

function createPasswordProof(user, secret, purpose) {
  if (!user?.vcPasswordHash) {
    throw new Error(
      "Les identifiants d’authentification sont incomplets."
    );
  }

  const data = JSON.stringify([
    purpose,
    String(user.userId),
    user.vcPasswordHash,
    normalizeEmail(user.vcEmail),
  ]);

  return crypto
    .createHmac("sha256", secret)
    .update(data)
    .digest("hex");
}

/**
 * Comparaison cryptographique sécurisée.
 */

function safeCompare(firstValue, secondValue) {
  if (
    typeof firstValue !== "string" ||
    typeof secondValue !== "string"
  ) {
    return false;
  }

  const first = Buffer.from(firstValue, "utf8");

  const second = Buffer.from(secondValue, "utf8");

  if (first.length !== second.length) {
    return false;
  }

  return crypto.timingSafeEqual(first, second);
}

/* =====================================================
   VERIFICATION DES HABILITATIONS
   ===================================================== */

/**
 * Vérifie le véritable rôle global SUPER_ADMIN.
 */

function isSuperAdmin(context) {
  return (
    context?.capabilities?.isSuperAdmin === true &&
    context?.estEditeur === true &&
    context?.globalRole?.globalRoleCode === "SUPER_ADMIN"
  );
}

/**
 * Vérifie la cohérence entre le JWT
 * et les habilitations actuelles dans SQL Server.
 */

function resolveAuthorizedSession(payload, context) {
  const tokenRole = normalizeRole(payload.roleCode);

  const tokenRoleId = parseId(payload.roleId);

  if (
    !ALLOWED_ROLES.includes(tokenRole) ||
    !tokenRoleId
  ) {
    return null;
  }

  /* =============================================
     CAS 1 : SUPER_ADMIN
     ============================================= */

  if (isSuperAdmin(context)) {
    const globalRoleId = parseId(
      context.globalRole.roleId
    );

    // Le SUPER_ADMIN est un utilisateur plateforme.
    // Il n'agit pas automatiquement au nom
    // d'une entreprise ou d'une boutique.

    if (
      tokenRole !== "SUPER_ADMIN" ||
      tokenRoleId !== globalRoleId ||
      payload.companyId !== null ||
      payload.storeId !== null ||
      payload.estEditeur !== true
    ) {
      return null;
    }

    return {
      companyId: null,

      storeId: null,

      roleCode: "SUPER_ADMIN",

      roleId: globalRoleId,

      estEditeur: true,

      stores: [],

      permissions: (context.permissions || []).filter(
        (permission) =>
          permission.btPlateforme === true ||
          permission.btPlateforme === 1
      ),
    };
  }

  // Un utilisateur sans rôle global actif
  // ne peut pas utiliser un JWT SUPER_ADMIN.

  if (
    tokenRole === "SUPER_ADMIN" ||
    payload.estEditeur !== false
  ) {
    return null;
  }

  /* =============================================
     CAS 2 : UTILISATEUR D'UNE ENTREPRISE
     ============================================= */

  const companies = context.companies || [];

  // Un utilisateur appartient à une seule
  // entreprise active.

  if (companies.length !== 1) {
    return null;
  }

  const company = companies[0];

  const companyId = parseId(company.companyId);

  const roleId = parseId(company.roleId);

  const roleCode = normalizeRole(company.roleCode);

  if (!companyId || !roleId) {
    return null;
  }

  if (
    !["ADMIN", "MANAGER", "CASHIER"].includes(roleCode)
  ) {
    return null;
  }

  // Comparaison du JWT avec les habilitations
  // réellement retournées par SQL Server.

  if (
    parseId(payload.companyId) !== companyId ||
    tokenRole !== roleCode ||
    tokenRoleId !== roleId
  ) {
    return null;
  }

  /* =============================================
     BOUTIQUES AUTORISEES
     ============================================= */

  const authorizedStores = (context.stores || []).filter(
    (store) =>
      parseId(store.companyId) === companyId &&
      parseId(store.storeId) !== null
  );

  const storeIds = [
    ...new Set(
      authorizedStores.map(
        (store) => parseId(store.storeId)
      )
    ),
  ];

  let storeId = null;

  if (payload.storeId !== null) {
    storeId = parseId(payload.storeId);

    if (!storeId || !storeIds.includes(storeId)) {
      return null;
    }
  }

  /* =============================================
     CAS ADMIN
     ============================================= */

  // Un ADMIN peut administrer son entreprise
  // sans être affecté directement à une boutique.
  //
  // Les procédures métier doivent vérifier
  // l'appartenance des boutiques à son entreprise.

  /* =============================================
     CAS MANAGER ET CASHIER
     ============================================= */

  if (["MANAGER", "CASHIER"].includes(roleCode)) {
    // Un gérant ou un caissier doit disposer
    // d'une boutique active et unique.

    if (!storeId || storeIds.length !== 1) {
      return null;
    }
  }

  /* =============================================
     PERMISSIONS DE L'ENTREPRISE
     ============================================= */

  const permissions = (context.permissions || []).filter(
    (permission) =>
      parseId(permission.companyId) === companyId &&
      parseId(permission.roleId) === roleId &&
      (
        permission.btPlateforme === false ||
        permission.btPlateforme === 0
      )
  );

  return {
    companyId,

    storeId,

    roleCode,

    roleId,

    estEditeur: false,

    stores: storeIds,

    permissions,
  };
}

/* =====================================================
   1. MIDDLEWARE D'AUTHENTIFICATION
   ===================================================== */

/**
 * Vérifie :
 *
 * - La présence du JWT.
 * - Sa signature.
 * - Son expiration.
 * - Son émetteur et son audience.
 * - Le type du jeton.
 * - Le statut réel du compte.
 * - La preuve cryptographique.
 * - L'entreprise autorisée.
 * - La boutique autorisée.
 * - Le rôle réel de l'utilisateur.
 *
 * Un seul appel SQL via UserDAL.getAuthContext().
 */

const protect = asyncHandler(async (req, res, next) => {
  /* =========================================
     ETAPE 1 : EXTRACTION DU JWT
     ========================================= */

  const header = req.headers.authorization;

  if (typeof header !== "string") {
    return sendError(res, 401, "Token manquant.");
  }

  const match = header.match(/^Bearer\s+([^\s]+)$/i);

  if (!match) {
    return sendError(
      res,
      401,
      "Format du token invalide."
    );
  }

  const token = match[1];

  const secret = getAccessSecret();

  let payload;

  /* =========================================
     ETAPE 2 : VERIFICATION DU JWT
     ========================================= */

  try {
    payload = jwt.verify(token, secret, {
      algorithms: ["HS256"],

      issuer: TOKEN_ISSUER,

      audience: ACCESS_TOKEN_AUDIENCE,
    });
  } catch (err) {
    return sendError(
      res,
      401,
      "Token invalide ou expiré."
    );
  }

  /* =========================================
     ETAPE 3 : VALIDATION DU CONTENU
     ========================================= */

  if (
    !payload ||
    typeof payload !== "object" ||
    payload.tokenType !== "access" ||
    !Number.isFinite(payload.exp) ||
    !parseId(payload.userId) ||
    !parseId(payload.roleId) ||
    typeof payload.passwordProof !== "string" ||
    !/^[a-f0-9]{64}$/.test(payload.passwordProof)
  ) {
    return sendError(
      res,
      401,
      "Token d’authentification invalide."
    );
  }

  const userId = parseId(payload.userId);

  /* =========================================
     ETAPE 4 : CHARGEMENT DU CONTEXTE COMPLET
     ========================================= */

  /*
   * Un seul appel SQL retourne :
   *
   * - Profil utilisateur.
   * - Hash du mot de passe.
   * - Entreprise.
   * - Boutiques.
   * - Rôles globaux.
   * - Permissions.
   *
   * Aucun cache permanent des habilitations.
   * Aucun SQL direct.
   */

  let authData;

  try {
    authData = await UserDAL.getAuthContext(userId);
  } catch (err) {
    if (err.status === 401) {
      return sendError(
        res,
        401,
        "Vos habilitations sont invalides. Veuillez vous reconnecter."
      );
    }

    // Transmission des erreurs techniques
    // au gestionnaire centralisé des erreurs.

    throw err;
  }

  if (!authData) {
    return sendError(
      res,
      401,
      "Compte introuvable ou désactivé."
    );
  }

  const { credentials, context } = authData;

  if (
    !credentials ||
    parseId(credentials.userId) !== userId ||
    !credentials.btIsActive
  ) {
    return sendError(
      res,
      401,
      "Compte introuvable ou désactivé."
    );
  }

  /* =========================================
     ETAPE 5 : VERIFICATION DE LA PREUVE
     ========================================= */

  const expectedProof = createPasswordProof(
    credentials,
    secret,
    "access"
  );

  if (
    !safeCompare(
      payload.passwordProof,
      expectedProof
    )
  ) {
    return sendError(
      res,
      401,
      "Votre session n’est plus valide. Veuillez vous reconnecter."
    );
  }

  /* =========================================
     ETAPE 6 : VERIFICATION DU PROFIL
     ========================================= */

  if (
    !context?.profile ||
    !context.profile.btIsActive ||
    parseId(context.profile.userId) !== userId
  ) {
    return sendError(
      res,
      401,
      "Compte introuvable ou désactivé."
    );
  }

  /* =========================================
     ETAPE 7 : VERIFICATION DU CONTEXTE
     ========================================= */

  const session = resolveAuthorizedSession(
    payload,
    context
  );

  if (!session) {
    return sendError(
      res,
      401,
      "Vos habilitations ont changé ou sont invalides. Veuillez vous reconnecter."
    );
  }

  /* =========================================
     ETAPE 8 : CONSTRUCTION DE REQ.USER
     ========================================= */

  const profile = context.profile;

  // Structure existante conservée.
  // Aucun hash, mot de passe ou secret exposé.

  req.user = {
    userId,

    vcLastName: profile.vcLastName,

    vcFirstName: profile.vcFirstName,

    vcEmail: profile.vcEmail,

    vcPhoneNumber: profile.vcPhoneNumber,

    btIsActive: true,

    companyId: session.companyId,

    storeId: session.storeId,

    roleCode: session.roleCode,

    roleId: session.roleId,

    estEditeur: session.estEditeur,

    stores: session.stores,

    permissions: session.permissions,
  };

  /* =========================================
     ETAPE 9 : CONSERVATION DU CONTEXTE
     ========================================= */

  /*
   * OPTIMISATION :
   *
   * Le contexte a déjà été récupéré et vérifié.
   *
   * Les controllers peuvent le réutiliser sans
   * appeler de nouveau :
   *
   * - UserDAL.findById()
   * - UserDAL.getContext()
   *
   * Le contexte est propre à cette requête HTTP.
   * Il n'est pas conservé entre les requêtes.
   *
   * Ne jamais transmettre credentials ou authData.
   * UserDAL sépare déjà le profil public du hash.
   */

  req.authContext = context;

  /* =========================================
     ETAPE 10 : AUTORISER LA REQUETE
     ========================================= */

  return next();
});

/* =====================================================
   2. MIDDLEWARE DE VERIFICATION DES ROLES
   ===================================================== */

/**
 * Restreint l'accès aux rôles autorisés.
 *
 * Exemples :
 *
 * requireRole("SUPER_ADMIN")
 * requireRole("ADMIN", "MANAGER")
 * requireRole("CASHIER")
 * requireRole("CAISSIER")
 *
 * Doit être exécuté après protect.
 */

const requireRole = (...roleCodes) => {
  const authorizedRoles = [
    ...new Set(roleCodes.map(normalizeRole)),
  ];

  return (req, res, next) => {
    if (!req.user) {
      return sendError(
        res,
        401,
        "Authentification obligatoire."
      );
    }

    const currentRole = normalizeRole(
      req.user.roleCode
    );

    if (
      !ALLOWED_ROLES.includes(currentRole) ||
      !authorizedRoles.includes(currentRole)
    ) {
      return sendError(
        res,
        403,
        "Accès refusé pour ce rôle."
      );
    }

    // Protection supplémentaire du rôle global.

    if (
      currentRole === "SUPER_ADMIN" &&
      req.user.estEditeur !== true
    ) {
      return sendError(
        res,
        403,
        "Habilitation SUPER_ADMIN invalide."
      );
    }

    return next();
  };
};

/* =====================================================
   EXPORTATION DES MIDDLEWARES
   ===================================================== */

module.exports = {
  protect,
  requireRole,
};