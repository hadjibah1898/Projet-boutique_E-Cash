/**
 * @file userStoreDAL.js
 * @description Gestion des affectations utilisateur-boutique.
 *
 * Base de donnees : GestionsBoutiquesV3.
 *
 * Acces exclusif aux donnees via les procedures stockees.
 *
 * Regles metier :
 * - Un MANAGER appartient a une seule boutique.
 * - Un CAISSIER appartient a une seule boutique.
 * - ADMIN : gestion des affectations de son entreprise.
 * - MANAGER : gestion des caissiers de sa boutique.
 * - Conservation des affectations historiques.
 *
 * @module DAL/UserStore
 */

const { sql, poolPromise } = require('../config/db');
const UserDAL = require('./userDAL');

class UserStoreDAL {

  // ==========================================================
  // 1. OUTILS INTERNES
  // ==========================================================

  /**
   * Recupere une requete SQL Server.
   */
  static async _getRequest(transaction = null) {
    if (transaction) {
      return new sql.Request(transaction);
    }

    const pool = await poolPromise;

    return pool.request();
  }

  /**
   * Valide un identifiant entier positif.
   */
  static _requirePositiveInt(value, name) {
    const validType =
      typeof value === 'number' ||
      typeof value === 'string';

    if (
      !validType ||
      (
        typeof value === 'string' &&
        !/^\d+$/.test(value.trim())
      )
    ) {
      const error = new Error(
        `${name} doit etre un entier positif.`
      );

      error.status = 400;

      throw error;
    }

    const parsed = Number(value);

    if (
      !Number.isInteger(parsed) ||
      parsed <= 0 ||
      parsed > 2147483647
    ) {
      const error = new Error(
        `${name} doit etre un entier positif valide.`
      );

      error.status = 400;

      throw error;
    }

    return parsed;
  }

  /**
   * Valide un filtre booleen facultatif.
   */
  static _optionalBoolean(value) {
    if (value === null || value === undefined) {
      return null;
    }

    if (value === true || value === 1) {
      return true;
    }

    if (value === false || value === 0) {
      return false;
    }

    const error = new Error(
      'Le filtre du statut doit etre un booleen.'
    );

    error.status = 400;

    throw error;
  }

  /**
   * Normalise les roles pour conserver la compatibilite
   * avec le backend et le frontend existants.
   */
  static _normalizeRole(roleCode) {
    const code = String(roleCode || '')
      .trim()
      .toUpperCase();

    if (code === 'CAISSIER') {
      return 'CASHIER';
    }

    return code || null;
  }

  /**
   * Transforme les erreurs SQL en erreurs applicatives.
   */
  static _mapSqlError(err) {
    const sqlNumber = Number(
      err?.sqlNumber ??
      err?.number ??
      err?.originalError?.info?.number
    );

    if (
      !Number.isInteger(sqlNumber) ||
      sqlNumber < 50000 ||
      sqlNumber >= 60000
    ) {
      return err;
    }

    const clean = new Error(err.message);

    clean.sqlNumber = sqlNumber;

    const badRequestCodes = [
      51210,
      51211,
      51220,
      51221,
      51222,
      51240,
      51241,
      51260,
      51261,
      51262,
      51263,
      51264
    ];

    const forbiddenCodes = [
      51212,
      51213,
      51223,
      51224,
      51225,
      51228,
      51229,
      51242,
      51243,
      51244,
      51247,
      51248,
      51266,
      51267,
      51269
    ];

    const conflictCodes = [
      51214,
      51226,
      51227,
      51230,
      51231,
      51245,
      51246,
      51249,
      51250,
      51251,
      51252,
      51268,
      51270,
      51271
    ];

    if (badRequestCodes.includes(sqlNumber)) {
      clean.status = 400;

    } else if (forbiddenCodes.includes(sqlNumber)) {
      clean.status = 403;

    } else if (conflictCodes.includes(sqlNumber)) {
      clean.status = 409;

    } else if (sqlNumber === 51265) {
      clean.status = 503;

    } else if (
      sqlNumber === 51272 ||
      sqlNumber === 51273
    ) {
      clean.status = 500;
    }

    return clean;
  }

  /**
   * Transforme une ligne SQL V3 vers le format
   * attendu par le backend existant.
   */
  static _mapUserStore(row) {
    if (!row) {
      return null;
    }

    const {
      vcMotDePasseHash,
      vcPasswordHash,
      ...safeRow
    } = row;

    const roleCode = UserStoreDAL._normalizeRole(
      row.vcCodeRole ?? row.roleCode
    );

    const userId =
      row.utilisateurId ??
      row.userId ??
      null;

    const storeId =
      row.boutiqueId ??
      row.storeId ??
      null;

    const companyId =
      row.entrepriseId ??
      row.companyId ??
      null;

    const userStoreId =
      row.utilisateurBoutiqueId ??
      row.userStoreId ??
      null;

    const userActive =
      row.btIsActive ??
      row.btActif;

    const assignmentActive =
      row.btAffectationActive ??
      row.btEnabled ??
      row.btActif;

    return {
      ...safeRow,

      _id: userId,

      userStoreId,

      userId,

      storeId,

      companyId,

      userCompanyId:
        row.utilisateurEntrepriseId ??
        row.userCompanyId ??
        null,

      roleId:
        row.roleId ?? null,

      roleCode,

      vcRoleCode: roleCode,

      storeRoleCode: roleCode,

      roleName:
        row.vcRole ??
        row.roleName ??
        null,

      vcLastName:
        row.vcNom ??
        row.vcLastName ??
        null,

      vcFirstName:
        row.vcPrenom ??
        row.vcFirstName ??
        null,

      vcEmail:
        row.vcEmail ?? null,

      vcPhoneNumber:
        row.vcTelephone ??
        row.vcPhoneNumber ??
        null,

      vcAddress:
        row.vcAdresse ??
        row.vcAddress ??
        null,

      vcStoreName:
        row.vcNomBoutique ??
        row.vcStoreName ??
        null,

      vcStoreCode:
        row.vcCodeBoutique ??
        row.vcStoreCode ??
        null,

      vcCompanyName:
        row.vcNomEntreprise ??
        row.vcCompanyName ??
        null,

      assignedByUserId:
        row.attribueParUserId ??
        row.assignedByUserId ??
        null,

      dtStartDate:
        row.dtDebut ??
        row.dtStartDate ??
        null,

      dtEndDate:
        row.dtFin ??
        row.dtEndDate ??
        null,

      dtAssignedAt:
        row.dtDebut ??
        row.dtAssignedAt ??
        null,

      dtCreatedAt:
        row.dtCreation ??
        row.dtCreatedAt ??
        null,

      dtLastLogin:
        row.dtDerniereConnexion ??
        row.dtLastLogin ??
        null,

      dtLastUpdated:
        row.dtLastUpdate ??
        row.dtLastUpdated ??
        null,

      btIsActive:
        userActive === undefined ||
        userActive === null
          ? null
          : userActive === true ||
            userActive === 1,

      btEnabled:
        assignmentActive === undefined ||
        assignmentActive === null
          ? null
          : assignmentActive === true ||
            assignmentActive === 1,

      estEditeur: false
    };
  }

  // ==========================================================
  // 2. AFFECTER UN UTILISATEUR A UNE BOUTIQUE
  // ==========================================================

  /**
   * Affecte un utilisateur existant.
   *
   * Le role est determine par SQL Server.
   * Aucun changement de role n'est effectue.
   */
  static async assign(data = {}) {
    const {
      userId,
      storeId,
      assignedByUserId,
      transaction = null
    } = data;

    const utilisateurId =
      UserStoreDAL._requirePositiveInt(
        userId,
        'userId'
      );

    const boutiqueId =
      UserStoreDAL._requirePositiveInt(
        storeId,
        'storeId'
      );

    const demandeurId =
      UserStoreDAL._requirePositiveInt(
        assignedByUserId,
        'assignedByUserId'
      );

    try {
      const request =
        await UserStoreDAL._getRequest(transaction);

      const result = await request

        .input(
          'demandeurId',
          sql.Int,
          demandeurId
        )

        .input(
          'utilisateurId',
          sql.Int,
          utilisateurId
        )

        .input(
          'boutiqueId',
          sql.Int,
          boutiqueId
        )

        .execute(
          'dbo.uspAffecterUtilisateurBoutique'
        );

      const row = result.recordset?.[0];

      if (!row) {
        const error = new Error(
          'Aucun resultat retourne apres affectation.'
        );

        error.status = 500;

        throw error;
      }

      return UserStoreDAL._mapUserStore(row);

    } catch (err) {
      throw UserStoreDAL._mapSqlError(err);
    }
  }

  // ==========================================================
  // 3. LISTER LES UTILISATEURS D'UNE BOUTIQUE
  // ==========================================================

  /**
   * Liste les utilisateurs affectes a une boutique.
   *
   * btIsActive :
   * null  = tous les comptes affectes.
   * true  = comptes actifs.
   * false = comptes desactives.
   */
  static async listUsers(
    storeId,
    requestedByUserId = null,
    btIsActive = null
  ) {
    const boutiqueId =
      UserStoreDAL._requirePositiveInt(
        storeId,
        'storeId'
      );

    const demandeurId =
      UserStoreDAL._requirePositiveInt(
        requestedByUserId,
        'requestedByUserId'
      );

    const btActif =
      UserStoreDAL._optionalBoolean(
        btIsActive
      );

    try {
      const request =
        await UserStoreDAL._getRequest();

      const result = await request

        .input(
          'demandeurId',
          sql.Int,
          demandeurId
        )

        .input(
          'boutiqueId',
          sql.Int,
          boutiqueId
        )

        .input(
          'btActif',
          sql.Bit,
          btActif
        )

        .execute(
          'dbo.uspListerUtilisateursParBoutique'
        );

      return (result.recordset || []).map(
        row => UserStoreDAL._mapUserStore(row)
      );

    } catch (err) {
      throw UserStoreDAL._mapSqlError(err);
    }
  }

  // ==========================================================
  // 4. RECUPERER LES BOUTIQUES D'UN UTILISATEUR
  // ==========================================================

  /**
   * Recupere les boutiques actives de l'utilisateur.
   *
   * Consultation de son propre contexte uniquement.
   * Utilise les procedures existantes de UserDAL.
   */
  static async getStoresByUserId(
    userId,
    requestedByUserId = null
  ) {
    const utilisateurId =
      UserStoreDAL._requirePositiveInt(
        userId,
        'userId'
      );

    const demandeurId =
      UserStoreDAL._requirePositiveInt(
        requestedByUserId,
        'requestedByUserId'
      );

    if (utilisateurId !== demandeurId) {
      const error = new Error(
        'La consultation du contexte boutique d un autre utilisateur est interdite.'
      );

      error.status = 403;

      throw error;
    }

    try {
      const context =
        await UserDAL.getContext(utilisateurId);

      if (
        !context ||
        context.profile?.btIsActive !== true
      ) {
        return [];
      }

      if (
        context.capabilities?.isSuperAdmin === true
      ) {
        return [];
      }

      const companies = context.companies || [];

      if (companies.length !== 1) {
        const error = new Error(
          'Les affectations entreprise sont incoherentes.'
        );

        error.status = 409;

        throw error;
      }

      const company = companies[0];

      const roleCode =
        UserStoreDAL._normalizeRole(
          company.roleCode
        );

      const stores = (context.stores || []).filter(
        store =>
          Number(store.companyId) ===
          Number(company.companyId)
      );

      if (
        (
          roleCode === 'MANAGER' ||
          roleCode === 'CASHIER'
        ) &&
        stores.length > 1
      ) {
        const error = new Error(
          'Un gerant ou un caissier ne peut appartenir qu a une seule boutique.'
        );

        error.status = 409;

        throw error;
      }

      return stores.map(store =>
        UserStoreDAL._mapUserStore({
          ...store,

          userId: utilisateurId,

          roleId: company.roleId,

          roleCode,

          vcCompanyName:
            company.vcCompanyName,

          btIsActive: true,

          btEnabled: true
        })
      );

    } catch (err) {
      throw UserStoreDAL._mapSqlError(err);
    }
  }

  // ==========================================================
  // 5. REVOQUER UNE AFFECTATION
  // ==========================================================

  /**
   * Retire une affectation sans supprimer l'historique.
   *
   * Les controles financiers sont effectues par SQL Server.
   */
  static async revoke(
    userStoreId,
    requestedByUserId = null
  ) {
    const utilisateurBoutiqueId =
      UserStoreDAL._requirePositiveInt(
        userStoreId,
        'userStoreId'
      );

    const demandeurId =
      UserStoreDAL._requirePositiveInt(
        requestedByUserId,
        'requestedByUserId'
      );

    try {
      const request =
        await UserStoreDAL._getRequest();

      const result = await request

        .input(
          'demandeurId',
          sql.Int,
          demandeurId
        )

        .input(
          'utilisateurBoutiqueId',
          sql.Int,
          utilisateurBoutiqueId
        )

        .execute(
          'dbo.uspRevoquerAffectationBoutique'
        );

      const row = result.recordset?.[0];

      if (!row) {
        const error = new Error(
          'Aucun resultat retourne apres revocation.'
        );

        error.status = 500;

        throw error;
      }

      return Number(row.lignesAffectees) > 0;

    } catch (err) {
      throw UserStoreDAL._mapSqlError(err);
    }
  }

  // ==========================================================
  // 6. SYNCHRONISER LES GERANTS D'UNE BOUTIQUE
  // ==========================================================

  /**
   * Synchronise uniquement les MANAGER.
   *
   * La transaction est geree integralement dans SQL Server.
   *
   * Une liste vide demande la revocation de tous les gerants.
   * Une liste absente ou invalide est refusee.
   */
  static async syncManagers(
    storeId,
    managerIds,
    assignedByUserId
  ) {
    const boutiqueId =
      UserStoreDAL._requirePositiveInt(
        storeId,
        'storeId'
      );

    const demandeurId =
      UserStoreDAL._requirePositiveInt(
        assignedByUserId,
        'assignedByUserId'
      );

    if (!Array.isArray(managerIds)) {
      const error = new Error(
        'La liste des gerants doit etre un tableau.'
      );

      error.status = 400;

      throw error;
    }

    // Validation et suppression des doublons.

    const gerants = [
      ...new Set(
        managerIds.map(
          (managerId, index) =>
            UserStoreDAL._requirePositiveInt(
              managerId,
              `managerIds[${index}]`
            )
        )
      )
    ];

    const vcGerantsJson =
      JSON.stringify(gerants);

    try {
      const request =
        await UserStoreDAL._getRequest();

      const result = await request

        .input(
          'demandeurId',
          sql.Int,
          demandeurId
        )

        .input(
          'boutiqueId',
          sql.Int,
          boutiqueId
        )

        .input(
          'vcGerantsJson',
          sql.NVarChar(sql.MAX),
          vcGerantsJson
        )

        .execute(
          'dbo.uspSynchroniserGerantsBoutique'
        );

      /*
       * Les procedures internes peuvent retourner
       * plusieurs jeux de resultats.
       *
       * Le dernier jeu contient le bilan global.
       */

      const recordsets =
        result.recordsets || [];

      const lastRecordset =
        recordsets.length > 0
          ? recordsets[recordsets.length - 1]
          : result.recordset;

      const row = lastRecordset?.[0];

      if (
        !row ||
        (
          row.btSynchronisationReussie !== true &&
          row.btSynchronisationReussie !== 1
        )
      ) {
        const error = new Error(
          'La synchronisation des gerants n a pas retourne de confirmation.'
        );

        error.status = 500;

        throw error;
      }

      return {
        ...row,

        storeId: row.boutiqueId,

        companyId: row.entrepriseId,

        managersAdded:
          Number(row.nombreGerantsAjoutes || 0),

        managersRemoved:
          Number(row.nombreGerantsRevoques || 0),

        managersRetained:
          Number(row.nombreGerantsConserves || 0),

        managersRequested:
          Number(row.nombreGerantsDemandes || 0),

        success: true,

        message: row.vcMessage
      };

    } catch (err) {
      throw UserStoreDAL._mapSqlError(err);
    }
  }
}

module.exports = UserStoreDAL;