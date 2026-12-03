/**
 * @file userDAL.js
 * @description Couche d'accès aux données utilisateur.
 * Base de données : GestionsBoutiquesV3.
 * Accès exclusif via les procédures stockées.
 * @module DAL/User
 */

"use strict";

const bcrypt = require("bcrypt");
const { sql, poolPromise } = require("../config/db");

const BCRYPT_ROUNDS = 10;
const SQL_ERR_MIN = 50000;
const SQL_ERR_MAX = 59999;

class UserDAL {
  /* =====================================================
     METHODES UTILITAIRES
     ===================================================== */

  static async _getRequest(transaction = null) {
    if (transaction) {
      return new sql.Request(transaction);
    }

    const pool = await poolPromise;

    return pool.request();
  }

  static _mapSqlError(err) {
    if (
      err &&
      typeof err.number === "number" &&
      err.number >= SQL_ERR_MIN &&
      err.number <= SQL_ERR_MAX
    ) {
      const wrapped = new Error(err.message);

      wrapped.sqlNumber = err.number;

      return wrapped;
    }

    return err;
  }

  static _requirePositiveInt(value, name) {
    if (value === null || value === undefined || value === "") {
      throw new Error(`${name} est obligatoire.`);
    }

    if (typeof value !== "number" && typeof value !== "string") {
      throw new Error(`${name} doit être un entier strictement positif.`);
    }

    if (typeof value === "string" && !/^\d+$/.test(value.trim())) {
      throw new Error(`${name} doit être un entier strictement positif.`);
    }

    const n = Number(value);

    if (!Number.isInteger(n) || n <= 0 || n > 2147483647) {
      throw new Error(`${name} doit être un entier strictement positif.`);
    }

    return n;
  }

  static _optionalPositiveInt(value, name) {
    if (value === null || value === undefined) {
      return null;
    }

    return UserDAL._requirePositiveInt(value, name);
  }

  static _cleanString(value, opts = {}) {
    if (value === null || value === undefined) {
      return null;
    }

    let s = String(value).trim();

    if (s === "") {
      return null;
    }

    if (opts.lower) {
      s = s.toLowerCase();
    }

    if (opts.max && s.length > opts.max) {
      throw new Error(`La valeur dépasse ${opts.max} caractères.`);
    }

    return s;
  }

  static _requireBoolean(value, name) {
    if (value === true || value === 1) {
      return true;
    }

    if (value === false || value === 0) {
      return false;
    }

    throw new Error(`${name} doit être une valeur booléenne.`);
  }

  static _optionalBoolean(value, name) {
    if (value === null || value === undefined) {
      return null;
    }

    return UserDAL._requireBoolean(value, name);
  }

  static _validatePassword(password) {
    if (typeof password !== "string" || password.length < 8) {
      throw new Error("Le mot de passe doit contenir au moins 8 caractères.");
    }

    if (Buffer.byteLength(password, "utf8") > 72) {
      throw new Error(
        "Le mot de passe dépasse la limite de 72 octets de bcrypt.",
      );
    }
  }

  static async _hashPassword(password) {
    UserDAL._validatePassword(password);

    return bcrypt.hash(password, BCRYPT_ROUNDS);
  }

  static _validatePasswordHash(hash) {
    if (
      typeof hash !== "string" ||
      !/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(hash)
    ) {
      throw new Error("L’empreinte du mot de passe est invalide.");
    }
  }

  /**
   * Exécution centralisée des procédures stockées.
   *
   * Chaque paramètre contient :
   * [nom, type SQL, valeur]
   */
  static async _execute(procedure, parameters = [], transaction = null) {
    try {
      const request = await UserDAL._getRequest(transaction);

      for (const [name, type, value] of parameters) {
        request.input(name, type, value === undefined ? null : value);
      }

      return await request.execute(`dbo.${procedure}`);
    } catch (err) {
      throw UserDAL._mapSqlError(err);
    }
  }

  static _firstRow(result) {
    return result?.recordset?.[0] || null;
  }

  static _rows(result) {
    return result?.recordset || [];
  }

  /* =====================================================
     COMPATIBILITE DES ROLES
     ===================================================== */

  static _mapRoleCode(code) {
    if (!code) {
      return null;
    }

    const normalized = String(code).toUpperCase();

    if (normalized === "CAISSIER") {
      return "CASHIER";
    }

    return normalized;
  }

  /* =====================================================
     MAPPING DES UTILISATEURS
     ===================================================== */

  static _mapUtilisateur(row, { includePasswordHash = false } = {}) {
    if (!row) {
      return null;
    }

    // Ne jamais exposer automatiquement les empreintes.

    const { vcMotDePasseHash, vcPasswordHash, ...safeRow } = row;

    const mapped = {
      ...safeRow,

      userId: row.utilisateurId ?? null,

      vcLastName: row.vcNom ?? null,

      vcFirstName: row.vcPrenom ?? null,

      vcEmail: row.vcEmail ?? null,

      vcPhoneNumber: row.vcTelephone ?? null,

      vcAddress: row.vcAdresse ?? null,

      btIsActive: row.btActif === true || row.btActif === 1,

      dtLastLogin: row.dtDerniereConnexion ?? null,

      dtCreatedAt: row.dtCreation ?? null,

      dtLastUpdated: row.dtLastUpdate ?? null,

      // Compatibilité temporaire avec le frontend.
      genderId: null,
      genderCode: null,
      vcPhotoUrl: null,
    };

    if ("entrepriseId" in row) {
      mapped.companyId = row.entrepriseId;
    }

    if ("vcNomEntreprise" in row) {
      mapped.vcCompanyName = row.vcNomEntreprise;
    }

    if ("utilisateurEntrepriseId" in row) {
      mapped.userCompanyId = row.utilisateurEntrepriseId;
    }

    if ("boutiqueId" in row) {
      mapped.storeId = row.boutiqueId;
    }

    if ("vcNomBoutique" in row) {
      mapped.vcStoreName = row.vcNomBoutique;
    }

    if ("vcCodeBoutique" in row) {
      mapped.vcStoreCode = row.vcCodeBoutique;
    }

    if ("utilisateurBoutiqueId" in row) {
      mapped.userStoreId = row.utilisateurBoutiqueId;
    }

    if ("vcCodeRole" in row) {
      mapped.roleCode = UserDAL._mapRoleCode(row.vcCodeRole);

      mapped.vcRoleCode = mapped.roleCode;
    }

    if ("vcCodeRoleEntreprise" in row) {
      mapped.companyRoleCode = UserDAL._mapRoleCode(row.vcCodeRoleEntreprise);
    }

    if ("vcCodeRoleGlobal" in row) {
      mapped.globalRoleCode = UserDAL._mapRoleCode(row.vcCodeRoleGlobal);
    }

    if ("estEditeur" in row) {
      mapped.estEditeur =
        mapped.btIsActive && (row.estEditeur === true || row.estEditeur === 1);
    }

    // Usage interne exclusivement.

    if (includePasswordHash) {
      mapped.vcPasswordHash = vcMotDePasseHash ?? vcPasswordHash ?? null;
    }

    return mapped;
  }

  /* =====================================================
     MAPPING DES INSCRIPTIONS
     ===================================================== */

  static _mapRegistration(row) {
    if (!row) {
      return null;
    }

    const { vcMotDePasseHash, vcPasswordHash, ...safeRow } = row;

    const statusMap = {
      EN_ATTENTE: "PENDING",
      APPROUVE: "APPROVED",
      REJETE: "REJECTED",
    };

    return {
      ...safeRow,

      registrationRequestId: row.inscriptionId ?? null,

      userId: row.utilisateurId ?? null,

      companyId: row.entrepriseId ?? null,

      vcLastName: row.vcNom ?? null,

      vcFirstName: row.vcPrenom ?? null,

      vcPhoneNumber: row.vcTelephone ?? null,

      vcCompanyName: row.vcNomEntreprise ?? row.vcNomEntrepriseDemandee ?? null,

      vcStatus: statusMap[row.vcCodeStatut] ?? row.vcCodeStatut ?? null,

      registrationRequestStatusId: row.statutInscriptionId ?? null,

      dtRequestedAt: row.dtCreation ?? null,

      processedByUserId: row.traiteParUserId ?? null,

      vcRejectionReason:
        row.vcCodeStatut === "REJETE" ? row.vcCommentaire : null,

      isApproved: row.vcCodeStatut === "APPROUVE",
    };
  }

  /* =====================================================
     PREPARATION DES PARAMETRES UTILISATEUR
     ===================================================== */

  static async _prepareUserParameters(data = {}) {
    const nom = UserDAL._cleanString(data.vcLastName, { max: 50 });

    const prenom = UserDAL._cleanString(data.vcFirstName, { max: 50 });

    const email = UserDAL._cleanString(data.vcEmail, { lower: true, max: 100 });

    const telephone = UserDAL._cleanString(data.vcPhoneNumber, { max: 20 });

    const adresse = UserDAL._cleanString(data.vcAddress, { max: 150 });

    if (!nom) {
      throw new Error("Le nom est obligatoire.");
    }

    if (!prenom) {
      throw new Error("Le prénom est obligatoire.");
    }

    if (!email && !telephone) {
      throw new Error("Un email ou un téléphone est obligatoire.");
    }

    const hash = await UserDAL._hashPassword(data.password);

    return [
      ["vcNom", sql.VarChar(50), nom],

      ["vcPrenom", sql.VarChar(50), prenom],

      ["vcMotDePasseHash", sql.VarChar(255), hash],

      ["vcEmail", sql.VarChar(100), email],

      ["vcTelephone", sql.VarChar(20), telephone],

      ["vcAdresse", sql.VarChar(150), adresse],
    ];
  }

  /* =====================================================
     1. AUTHENTIFICATION
     ===================================================== */

  /**
   * Recherche par email ou téléphone.
   * Retourne le hash pour usage interne uniquement.
   */

  static async findByLoginIdentifier(identifier) {
    const clean = UserDAL._cleanString(identifier);

    if (!clean) {
      return null;
    }

    const isEmail = clean.includes("@");

    const email = isEmail
      ? UserDAL._cleanString(clean, {
          lower: true,
          max: 100,
        })
      : null;

    const telephone = !isEmail
      ? UserDAL._cleanString(clean, {
          max: 20,
        })
      : null;

    const result = await UserDAL._execute(
      "uspRechercherUtilisateurParIdentifiant",
      [
        ["vcEmail", sql.VarChar(100), email],

        ["vcTelephone", sql.VarChar(20), telephone],
      ],
    );

    return UserDAL._mapUtilisateur(UserDAL._firstRow(result), {
      includePasswordHash: true,
    });
  }

  static async comparePassword(candidate, hash) {
    if (
      typeof candidate !== "string" ||
      !candidate ||
      !hash ||
      Buffer.byteLength(candidate, "utf8") > 72
    ) {
      return false;
    }

    return bcrypt.compare(candidate, hash);
  }

  static async updateLastLogin(userId) {
    const id = UserDAL._requirePositiveInt(userId, "userId");

    const result = await UserDAL._execute("uspActualiserDerniereConnexion", [
      ["utilisateurId", sql.Int, id],
    ]);

    const row = UserDAL._firstRow(result);

    return row?.lignesAffectees ?? result.rowsAffected?.[0] ?? 0;
  }

  /* =====================================================
     2. CREATION D'UN UTILISATEUR
     ===================================================== */

  /**
   * Crée uniquement l'identité utilisateur.
   * Ne crée aucune affectation ni aucun rôle.
   */

  static async create(data, transaction = null) {
    const parameters = await UserDAL._prepareUserParameters(data);

    const result = await UserDAL._execute(
      "uspCreerUtilisateur",
      parameters,
      transaction,
    );

    return UserDAL._mapUtilisateur(UserDAL._firstRow(result));
  }

  /* =====================================================
     3. RECHERCHE PAR IDENTIFIANT
     ===================================================== */

  static async findById(userId) {
    const id = UserDAL._requirePositiveInt(userId, "userId");

    const result = await UserDAL._execute("uspObtenirUtilisateurParId", [
      ["utilisateurId", sql.Int, id],
    ]);

    return UserDAL._mapUtilisateur(UserDAL._firstRow(result));
  }

  /* =====================================================
     4. LISTE DE TOUS LES UTILISATEURS
     ===================================================== */

  static async listAll(requestedByUserId, btIsActive = null) {
    const demandeurId = UserDAL._requirePositiveInt(
      requestedByUserId,
      "requestedByUserId",
    );

    const actif = UserDAL._optionalBoolean(btIsActive, "btIsActive");

    const result = await UserDAL._execute("uspListerUtilisateurs", [
      ["demandeurId", sql.Int, demandeurId],

      ["btActif", sql.Bit, actif],
    ]);

    return UserDAL._rows(result).map((row) => UserDAL._mapUtilisateur(row));
  }

  /* =====================================================
     5. LISTE DES UTILISATEURS PAR ENTREPRISE
     ===================================================== */

  static async listByCompany(companyId, requestedByUserId, btIsActive = null) {
    const entrepriseId = UserDAL._requirePositiveInt(companyId, "companyId");

    const demandeurId = UserDAL._requirePositiveInt(
      requestedByUserId,
      "requestedByUserId",
    );

    const actif = UserDAL._optionalBoolean(btIsActive, "btIsActive");

    const result = await UserDAL._execute(
      "uspListerUtilisateursParEntreprise",
      [
        ["demandeurId", sql.Int, demandeurId],

        ["entrepriseId", sql.Int, entrepriseId],

        ["btActif", sql.Bit, actif],
      ],
    );

    return UserDAL._rows(result).map((row) => UserDAL._mapUtilisateur(row));
  }

  /* =====================================================
     6. MODIFICATION DU PROFIL UTILISATEUR
     ===================================================== */

  static async update(
    userId,
    data,
    transaction = null,
    requestedByUserId = null,
  ) {
    const utilisateurId = UserDAL._requirePositiveInt(userId, "userId");

    const demandeurId = UserDAL._requirePositiveInt(
      requestedByUserId,
      "requestedByUserId",
    );

    const d = data || {};

    if (
      d.password !== undefined ||
      d.vcPasswordHash !== undefined ||
      d.vcMotDePasseHash !== undefined
    ) {
      throw new Error(
        "Utilisez la méthode dédiée à la modification du mot de passe.",
      );
    }

    const result = await UserDAL._execute(
      "uspModifierUtilisateur",
      [
        ["demandeurId", sql.Int, demandeurId],

        ["utilisateurId", sql.Int, utilisateurId],

        [
          "vcNom",
          sql.VarChar(50),
          UserDAL._cleanString(d.vcLastName, { max: 50 }),
        ],

        [
          "vcPrenom",
          sql.VarChar(50),
          UserDAL._cleanString(d.vcFirstName, { max: 50 }),
        ],

        [
          "vcEmail",
          sql.VarChar(100),
          UserDAL._cleanString(d.vcEmail, { lower: true, max: 100 }),
        ],

        [
          "vcTelephone",
          sql.VarChar(20),
          UserDAL._cleanString(d.vcPhoneNumber, { max: 20 }),
        ],

        [
          "vcAdresse",
          sql.VarChar(150),
          UserDAL._cleanString(d.vcAddress, { max: 150 }),
        ],
      ],
      transaction,
    );

    return UserDAL._mapUtilisateur(UserDAL._firstRow(result));
  }

  /* =====================================================
     7. ACTIVATION / DESACTIVATION
     ===================================================== */

  /**
   * Désactivation logique.
   * Les données et affectations sont conservées.
   */

  static async setActive(userId, btIsActive, requestedByUserId) {
    const utilisateurId = UserDAL._requirePositiveInt(userId, "userId");

    const demandeurId = UserDAL._requirePositiveInt(
      requestedByUserId,
      "requestedByUserId",
    );

    const actif = UserDAL._requireBoolean(btIsActive, "btIsActive");

    const result = await UserDAL._execute("uspModifierStatutUtilisateur", [
      ["demandeurId", sql.Int, demandeurId],

      ["utilisateurId", sql.Int, utilisateurId],

      ["btActif", sql.Bit, actif],
    ]);

    return UserDAL._mapUtilisateur(UserDAL._firstRow(result));
  }

  /* =====================================================
     8. CONTEXTE UTILISATEUR
     ===================================================== */

  /**
   * Méthode existante conservée pour la compatibilité.
   *
   * Recordsets :
   * 0 : entreprises
   * 1 : boutiques
   * 2 : rôles globaux
   * 3 : permissions
   */

  static async getContext(userId) {
    const id = UserDAL._requirePositiveInt(userId, "userId");

    const [profile, ctxResult] = await Promise.all([
      UserDAL.findById(id),

      UserDAL._execute("uspObtenirContexteUtilisateur", [
        ["utilisateurId", sql.Int, id],
      ]),
    ]);

    return UserDAL._mapContext(profile, ctxResult.recordsets || []);
  }

  /* =====================================================
     8.1. CONTEXTE D'AUTHENTIFICATION OPTIMISE
     ===================================================== */

  /**
   * Un seul appel SQL pour l'authentification.
   *
   * Recordsets :
   * 0 : profil avec hash
   * 1 : entreprises
   * 2 : boutiques
   * 3 : rôles globaux
   * 4 : permissions
   *
   * Usage interne exclusivement.
   */

  static async getAuthContext(userId) {
    const id = UserDAL._requirePositiveInt(userId, "userId");

    let result;

    try {
      result = await UserDAL._execute("uspObtenirContexteAuthentification", [
        ["utilisateurId", sql.Int, id],
      ]);
    } catch (err) {
      const sqlNumber = err.sqlNumber ?? err.number;

      // Compte inexistant ou désactivé.

      if (sqlNumber === 51005) {
        return null;
      }

      // Habilitations incohérentes.

      if (sqlNumber === 51006) {
        const error = new Error("Les habilitations du compte sont invalides.");

        error.status = 401;
        error.sqlNumber = sqlNumber;

        throw error;
      }

      // Les erreurs techniques restent visibles.

      throw err;
    }

    const rs = result.recordsets || [];

    if (rs.length !== 5) {
      throw new Error(
        "Le contexte d’authentification retourné par SQL Server est incomplet.",
      );
    }

    const row = rs[0]?.[0];

    if (!row) {
      return null;
    }

    // Identifiants internes contenant le hash.

    const credentials = UserDAL._mapUtilisateur(row, {
      includePasswordHash: true,
    });

    if (!credentials || credentials.userId !== id || !credentials.btIsActive) {
      return null;
    }

    UserDAL._validatePasswordHash(credentials.vcPasswordHash);

    // Profil public sans hash.

    const profile = UserDAL._mapUtilisateur(row);

    // Réutilisation du mapping commun.

    const context = UserDAL._mapContext(profile, rs.slice(1));

    return {
      credentials,
      context,
    };
  }

  /* =====================================================
     8.2. MAPPING COMMUN DU CONTEXTE
     ===================================================== */

  /**
   * Aucun appel SQL.
   * Traitement exclusivement en mémoire.
   */

  static _mapContext(profile, rs) {
    if (!profile || !profile.btIsActive) {
      const error = new Error("Le compte est introuvable ou désactivé.");

      error.status = 401;

      throw error;
    }

    if (!Array.isArray(rs) || rs.length < 4) {
      throw new Error(
        "Le contexte utilisateur retourné par SQL Server est incomplet.",
      );
    }

    /* ENTREPRISES */

    const companies = (rs[0] || []).map((c) => ({
      userCompanyId: c.utilisateurEntrepriseId,

      companyId: c.entrepriseId,

      vcCompanyName: c.vcNomEntreprise,

      roleId: c.roleId,

      roleCode: UserDAL._mapRoleCode(c.vcCodeRole),

      companyRoleCode: UserDAL._mapRoleCode(c.vcCodeRole),

      vcCodeRole: c.vcCodeRole,

      vcRole: c.vcRole,
    }));

    if (companies.length > 1) {
      const error = new Error(
        "Un utilisateur ne peut appartenir à plusieurs entreprises actives.",
      );

      error.status = 401;

      throw error;
    }

    /* BOUTIQUES */

    const stores = (rs[1] || []).map((s) => ({
      userStoreId: s.utilisateurBoutiqueId,

      storeId: s.boutiqueId,

      companyId: s.entrepriseId,

      vcStoreName: s.vcNomBoutique,

      vcStoreCode: s.vcCodeBoutique,

      roleId: s.roleId,

      roleCode: UserDAL._mapRoleCode(s.vcCodeRole),

      storeRoleCode: UserDAL._mapRoleCode(s.vcCodeRole),

      vcCodeRole: s.vcCodeRole,
    }));

    const companyIds = new Set(companies.map((c) => c.companyId));

    if (stores.some((s) => !companyIds.has(s.companyId))) {
      const error = new Error(
        "Une affectation boutique est incohérente avec l’entreprise.",
      );

      error.status = 401;

      throw error;
    }

    /* ROLES GLOBAUX */

    const globalRoles = (rs[2] || [])
      .filter((g) => g.btPlateforme === true || g.btPlateforme === 1)
      .map((g) => ({
        userGlobalRoleId: g.utilisateurRoleGlobalId,

        roleId: g.roleId,

        globalRoleCode: UserDAL._mapRoleCode(g.vcCodeRoleGlobal),

        vcRole: g.vcRole,

        estEditeur:
          (g.estEditeur === true || g.estEditeur === 1) &&
          g.vcCodeRoleGlobal === "SUPER_ADMIN",
      }));

    const superAdminRole = globalRoles.find(
      (g) => g.globalRoleCode === "SUPER_ADMIN" && g.estEditeur,
    );

    const globalRole = superAdminRole || globalRoles[0] || null;

    /* PERMISSIONS */

    const permissions = (rs[3] || []).map((p) => ({
      companyId: p.entrepriseId ?? null,

      roleId: p.roleId,

      permissionId: p.permissionId,

      permissionCode: p.vcCodePermission,

      vcPermissionCode: p.vcCodePermission,

      vcPermission: p.vcPermission,

      vcModule: p.vcModule,

      btPlateforme: p.btPlateforme === true || p.btPlateforme === 1,
    }));

    /* CAPACITES UTILISATEUR */

    const roleCodes = new Set();

    globalRoles.forEach((g) => {
      if (g.globalRoleCode) {
        roleCodes.add(g.globalRoleCode);
      }
    });

    companies.forEach((c) => {
      if (c.roleCode) {
        roleCodes.add(c.roleCode);
      }
    });

    stores.forEach((s) => {
      if (s.roleCode) {
        roleCodes.add(s.roleCode);
      }
    });

    const capabilities = {
      isSuperAdmin: Boolean(superAdminRole),

      isAdmin: companies.some((c) => c.roleCode === "ADMIN"),

      isManager: companies.some((c) => c.roleCode === "MANAGER"),

      isCashier: companies.some((c) => c.roleCode === "CASHIER"),

      estEditeur: Boolean(superAdminRole),

      roleCodes: Array.from(roleCodes),
    };

    return {
      profile,
      companies,
      stores,
      globalRole,
      globalRoles,
      permissions,
      capabilities,

      estEditeur: Boolean(superAdminRole),
    };
  }

  /* =====================================================
     9. DEMANDE D'INSCRIPTION ADMINISTRATEUR
     ===================================================== */

  /**
   * Inscription publique réservée aux futurs ADMIN.
   * Création d'une nouvelle entreprise uniquement.
   */

  static async requestAdminRegistration(data = {}) {
    if (data.companyId != null || data.entrepriseId != null) {
      const error = new Error(
        "Le rattachement public à une entreprise existante est interdit.",
      );

      error.status = 400;

      throw error;
    }

    const nomEntreprise = UserDAL._cleanString(data.vcCompanyName, { max: 60 });

    if (!nomEntreprise) {
      const error = new Error(
        "Le nom de la nouvelle entreprise est obligatoire.",
      );

      error.status = 400;

      throw error;
    }

    const parameters = await UserDAL._prepareUserParameters(data);

    // La procédure ne possède pas vcAdresse.

    const inscriptionParameters = parameters.filter(
      ([name]) => name !== "vcAdresse",
    );

    const result = await UserDAL._execute(
      "uspDemanderInscriptionAdministrateur",
      [
        ...inscriptionParameters,

        ["entrepriseId", sql.Int, null],

        ["vcNomEntrepriseDemandee", sql.VarChar(60), nomEntreprise],
      ],
    );

    return UserDAL._mapRegistration(UserDAL._firstRow(result));
  }

  /* =====================================================
     10. LISTE DES INSCRIPTIONS EN ATTENTE
     ===================================================== */

  static async getPendingAdminRegistrations(requestedByUserId) {
    const demandeurId = UserDAL._requirePositiveInt(
      requestedByUserId,
      "requestedByUserId",
    );

    const result = await UserDAL._execute("uspListerInscriptionsEnAttente", [
      ["demandeurId", sql.Int, demandeurId],
    ]);

    return UserDAL._rows(result).map((row) => UserDAL._mapRegistration(row));
  }

  /* =====================================================
     11. VALIDATION / REJET D'UNE INSCRIPTION
     ===================================================== */

  static async processAdminRegistration({
    registrationRequestId,
    superAdminUserId,
    isApproved,
    vcRejectionReason = null,
    vcCommentaire = null,
  } = {}) {
    const inscriptionId = UserDAL._requirePositiveInt(
      registrationRequestId,
      "registrationRequestId",
    );

    const demandeurId = UserDAL._requirePositiveInt(
      superAdminUserId,
      "superAdminUserId",
    );

    const approuve = UserDAL._requireBoolean(isApproved, "isApproved");

    const commentaire = UserDAL._cleanString(
      vcCommentaire ?? vcRejectionReason,
      { max: 250 },
    );

    if (!approuve && !commentaire) {
      throw new Error("Le motif du rejet est obligatoire.");
    }

    const result = await UserDAL._execute(
      "uspTraiterInscriptionAdministrateur",
      [
        ["inscriptionId", sql.Int, inscriptionId],

        ["demandeurId", sql.Int, demandeurId],

        ["btApprouve", sql.Bit, approuve],

        ["vcCommentaire", sql.NVarChar(250), commentaire],
      ],
    );

    // L'initialisation de l'entreprise peut
    // produire un recordset intermédiaire.

    const recordsets = result.recordsets || [];

    let row = null;

    for (let i = recordsets.length - 1; i >= 0; i--) {
      row = recordsets[i].find(
        (item) =>
          item.inscriptionId === inscriptionId &&
          item.vcCodeStatut !== undefined,
      );

      if (row) {
        break;
      }
    }

    if (!row) {
      throw new Error(
        "Le résultat du traitement de l’inscription est introuvable.",
      );
    }

    return UserDAL._mapRegistration(row);
  }

  /* =====================================================
     12. RECHERCHE D'UNE INSCRIPTION EN ATTENTE
     ===================================================== */

  static async findPendingRegistrationByUserId(userId) {
    const id = UserDAL._requirePositiveInt(userId, "userId");

    const result = await UserDAL._execute("uspRechercherInscriptionEnAttente", [
      ["utilisateurId", sql.Int, id],
    ]);

    return UserDAL._mapRegistration(UserDAL._firstRow(result));
  }

  /* =====================================================
     13. LISTE DES UTILISATEURS DESACTIVES
     ===================================================== */

  static async getDeletedUsers(
    requestedByUserId,
    companyId = null,
    storeId = null,
  ) {
    const demandeurId = UserDAL._requirePositiveInt(
      requestedByUserId,
      "requestedByUserId",
    );

    const entrepriseId = UserDAL._optionalPositiveInt(companyId, "companyId");

    const boutiqueId = UserDAL._optionalPositiveInt(storeId, "storeId");

    const result = await UserDAL._execute("uspListerUtilisateursDesactives", [
      ["demandeurId", sql.Int, demandeurId],

      ["entrepriseId", sql.Int, entrepriseId],

      ["boutiqueId", sql.Int, boutiqueId],
    ]);

    return UserDAL._rows(result).map((row) => UserDAL._mapUtilisateur(row));
  }

  /* =====================================================
     14. CREATION D'UN GERANT
     ===================================================== */

  static async createManagerAndAssign(data = {}) {
    const demandeurId = UserDAL._requirePositiveInt(
      data.createdByUserId,
      "createdByUserId",
    );

    const entrepriseId = UserDAL._requirePositiveInt(
      data.companyId,
      "companyId",
    );

    const boutiqueId = UserDAL._requirePositiveInt(data.storeId, "storeId");

    const parameters = await UserDAL._prepareUserParameters(data);

    const result = await UserDAL._execute("uspCreerGerant", [
      ["demandeurId", sql.Int, demandeurId],

      ["entrepriseId", sql.Int, entrepriseId],

      ["boutiqueId", sql.Int, boutiqueId],

      ...parameters,
    ]);

    return UserDAL._mapUtilisateur(UserDAL._firstRow(result));
  }

  /* =====================================================
     15. CREATION D'UN CAISSIER
     ===================================================== */

  static async createCashierAndAssign(data = {}) {
    const demandeurId = UserDAL._requirePositiveInt(
      data.createdByUserId,
      "createdByUserId",
    );

    const boutiqueId = UserDAL._requirePositiveInt(data.storeId, "storeId");

    const parameters = await UserDAL._prepareUserParameters(data);

    const result = await UserDAL._execute("uspCreerCaissier", [
      ["demandeurId", sql.Int, demandeurId],

      ["boutiqueId", sql.Int, boutiqueId],

      ...parameters,
    ]);

    return UserDAL._mapUtilisateur(UserDAL._firstRow(result));
  }

  /**
   * Alias de compatibilité avec l'ancien contrôleur.
   */

  static async createCashier(data, createdByUserId, storeId) {
    return UserDAL.createCashierAndAssign({
      ...(data || {}),
      createdByUserId,
      storeId,
    });
  }

  /* =====================================================
     16. RECUPERATION INTERNE DES IDENTIFIANTS
     ===================================================== */

  /**
   * Méthode existante conservée.
   * Utilisée notamment par la gestion des mots de passe.
   */

  static async findCredentialsById(userId) {
    const id = UserDAL._requirePositiveInt(userId, "userId");

    const profile = await UserDAL.findById(id);

    if (!profile) {
      return null;
    }

    const identifier = profile.vcEmail || profile.vcPhoneNumber;

    if (!identifier) {
      return null;
    }

    const credentials = await UserDAL.findByLoginIdentifier(identifier);

    if (!credentials || Number(credentials.userId) !== id) {
      return null;
    }

    return credentials;
  }

  /* =====================================================
     17. MODIFICATION VOLONTAIRE DU MOT DE PASSE
     ===================================================== */

  static async changePassword(userId, currentPassword, newPassword) {
    const id = UserDAL._requirePositiveInt(userId, "userId");

    UserDAL._validatePassword(newPassword);

    const user = await UserDAL.findCredentialsById(id);

    if (!user || !user.btIsActive) {
      throw new Error("Le compte est introuvable ou désactivé.");
    }

    const passwordValid = await UserDAL.comparePassword(
      currentPassword,
      user.vcPasswordHash,
    );

    if (!passwordValid) {
      throw new Error("L’ancien mot de passe est incorrect.");
    }

    const samePassword = await UserDAL.comparePassword(
      newPassword,
      user.vcPasswordHash,
    );

    if (samePassword) {
      throw new Error(
        "Le nouveau mot de passe doit être différent de l’ancien.",
      );
    }

    const newPasswordHash = await UserDAL._hashPassword(newPassword);

    const result = await UserDAL._execute("uspModifierMotDePasse", [
      ["utilisateurId", sql.Int, id],

      ["vcAncienMotDePasseHash", sql.VarChar(255), user.vcPasswordHash],

      ["vcNouveauMotDePasseHash", sql.VarChar(255), newPasswordHash],
    ]);

    const row = UserDAL._firstRow(result);

    if (!row) {
      throw new Error("Le résultat de la modification est introuvable.");
    }

    return {
      ...row,

      userId: row.utilisateurId,

      success:
        row.btMotDePasseModifie === true || row.btMotDePasseModifie === 1,

      message: row.vcMessage,
    };
  }

  /* =====================================================
     18. REINITIALISATION DU MOT DE PASSE
     ===================================================== */

  /**
   * À appeler uniquement après validation complète
   * du jeton de réinitialisation.
   *
   * Ne jamais accepter le hash depuis le frontend.
   */

  static async resetPassword(userId, email, currentPasswordHash, newPassword) {
    const id = UserDAL._requirePositiveInt(userId, "userId");

    const vcEmail = UserDAL._cleanString(email, { lower: true, max: 100 });

    if (!vcEmail) {
      throw new Error("L’adresse email est obligatoire.");
    }

    UserDAL._validatePasswordHash(currentPasswordHash);

    UserDAL._validatePassword(newPassword);

    const samePassword = await UserDAL.comparePassword(
      newPassword,
      currentPasswordHash,
    );

    if (samePassword) {
      throw new Error(
        "Le nouveau mot de passe doit être différent de l’ancien.",
      );
    }

    const newPasswordHash = await UserDAL._hashPassword(newPassword);

    const result = await UserDAL._execute("uspReinitialiserMotDePasse", [
      ["utilisateurId", sql.Int, id],

      ["vcEmail", sql.VarChar(100), vcEmail],

      ["vcAncienMotDePasseHash", sql.VarChar(255), currentPasswordHash],

      ["vcNouveauMotDePasseHash", sql.VarChar(255), newPasswordHash],
    ]);

    const row = UserDAL._firstRow(result);

    if (!row) {
      throw new Error("Le résultat de la réinitialisation est introuvable.");
    }

    return {
      ...row,

      userId: row.utilisateurId,

      success:
        row.btMotDePasseReinitialise === true ||
        row.btMotDePasseReinitialise === 1,

      message: row.vcMessage,
    };
  }
}

module.exports = UserDAL;
