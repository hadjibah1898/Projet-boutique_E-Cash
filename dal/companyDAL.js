/**
 * @file companyDAL.js
 * @description Gestion des entreprises - GestionsBoutiquesV3.
 *
 * Accès exclusif via les procédures stockées.
 * Aucun SQL inline.
 *
 * @module DAL/Company
 */

const { sql, poolPromise } = require('../config/db');

class CompanyDAL {

  /**
   * Création d'une erreur métier.
   */
  static _createError(message, status) {
    const err = new Error(message);
    err.status = status;
    err.statusCode = status;
    return err;
  }

  /**
   * Correspondance des erreurs SQL vers HTTP.
   */
  static _mapSqlError(err) {
    const errorMap = {
      51300: 400,
      51301: 401,
      51302: 403,

      51310: 400,
      51311: 401,
      51312: 409,

      51320: 400,
      51321: 400,
      51322: 401,
      51323: 409,
      51324: 403,
      51325: 404,

      51330: 400,
      51331: 400,
      51332: 400,
      51333: 401,
      51334: 409,
      51335: 403,
      51336: 404,
      51337: 403,

      51340: 400,
      51341: 400,
      51342: 400,
      51343: 401,
      51344: 403,
      51345: 404,
      51346: 409
    };

    const number = Number(err?.number);

    if (errorMap[number]) {
      const cleanErr = CompanyDAL._createError(
        err.message,
        errorMap[number]
      );

      cleanErr.sqlNumber = number;

      return cleanErr;
    }

    return err;
  }

  /**
   * Validation stricte des identifiants SQL INT.
   */
  static _requirePositiveInt(value, fieldName) {

    const validType =
      typeof value === 'number' ||
      (
        typeof value === 'string' &&
        /^\d+$/.test(value)
      );

    if (!validType) {
      throw CompanyDAL._createError(
        `${fieldName} est invalide.`,
        400
      );
    }

    const id = Number(value);

    if (
      !Number.isSafeInteger(id) ||
      id <= 0 ||
      id > 2147483647
    ) {
      throw CompanyDAL._createError(
        `${fieldName} doit être un entier positif.`,
        400
      );
    }

    return id;
  }

  /**
   * Validation stricte des valeurs booléennes.
   */
  static _parseBoolean(value, fieldName, optional = false) {

    if (
      optional &&
      (value === undefined || value === null)
    ) {
      return null;
    }

    if (
      value === true ||
      value === 1 ||
      value === '1' ||
      value === 'true'
    ) {
      return true;
    }

    if (
      value === false ||
      value === 0 ||
      value === '0' ||
      value === 'false'
    ) {
      return false;
    }

    throw CompanyDAL._createError(
      `${fieldName} doit être un booléen valide.`,
      400
    );
  }

  /**
   * Validation des champs texte.
   *
   * undefined : conserver la valeur existante.
   * null      : conserver la valeur existante.
   * ''        : effacer un champ facultatif.
   */
  static _validateText(
    value,
    fieldName,
    maxLength,
    required = false
  ) {

    if (value === undefined || value === null) {
      return null;
    }

    if (typeof value !== 'string') {
      throw CompanyDAL._createError(
        `${fieldName} doit être une chaîne de caractères.`,
        400
      );
    }

    const text = value.trim();

    if (required && !text) {
      throw CompanyDAL._createError(
        `${fieldName} ne peut pas être vide.`,
        400
      );
    }

    if (text.length > maxLength) {
      throw CompanyDAL._createError(
        `${fieldName} ne doit pas dépasser ${maxLength} caractères.`,
        400
      );
    }

    return text;
  }

  /**
   * Correspondance entre les champs français SQL
   * et les champs utilisés par le frontend.
   */
  static _mapCompany(row) {

    if (!row) {
      return null;
    }

    const company = {
      companyId: row.entrepriseId,

      vcCompanyName: row.vcNomEntreprise,

      vcRccm: row.vcRccm,

      vcPhoneNumber: row.vcNumeroTelephone,

      vcEmail: row.vcEmail,

      vcAddress: row.vcAdresse,

      vcLogoUrl: row.vcUrlLogo,

      vcCurrency: row.vcDevise,

      btEnabled: Boolean(row.btActif),

      dtCreatedAt: row.dtCreation,

      dtLastUpdated: row.dtLastUpdate
    };

    // Informations supplémentaires lorsque
    // la procédure retourne le rôle utilisateur.

    if (row.roleId !== undefined) {
      company.roleId = row.roleId;
    }

    if (row.vcCodeRole !== undefined) {
      company.roleCode =
        row.vcCodeRole === 'CAISSIER'
          ? 'CASHIER'
          : row.vcCodeRole;
    }

    if (row.vcRole !== undefined) {
      company.roleName = row.vcRole;
    }

    return company;
  }

  /**
   * Exécution centralisée des procédures stockées.
   */
  static async _execute(procedure, parameters = []) {

    try {

      const pool = await poolPromise;
      const request = pool.request();

      for (const [name, type, value] of parameters) {
        request.input(name, type, value);
      }

      return await request.execute(procedure);

    } catch (err) {

      throw CompanyDAL._mapSqlError(err);

    }
  }

  /**
   * Création directe interdite.
   *
   * Une entreprise est créée uniquement après
   * validation de l'inscription administrateur.
   */
  static async create() {

    throw CompanyDAL._createError(
      "La création directe d'une entreprise est interdite. " +
      "Utilisez le processus d'inscription administrateur.",
      403
    );
  }

  /**
   * Liste globale des entreprises.
   *
   * SUPER_ADMIN uniquement.
   *
   * btEnabled = null : toutes.
   * btEnabled = true : actives.
   * btEnabled = false : désactivées.
   */
  static async getAll(
    requestedByUserId,
    btEnabled = null
  ) {

    const demandeurId = CompanyDAL._requirePositiveInt(
      requestedByUserId,
      'requestedByUserId'
    );

    const btActif = CompanyDAL._parseBoolean(
      btEnabled,
      'btEnabled',
      true
    );

    const result = await CompanyDAL._execute(
      'dbo.uspListerEntreprises',
      [
        ['demandeurId', sql.Int, demandeurId],
        ['btActif', sql.Bit, btActif]
      ]
    );

    return (result.recordset || []).map(
      row => CompanyDAL._mapCompany(row)
    );
  }

  /**
   * Consultation du parc des entreprises (SUPER_ADMIN uniquement).
   * Retourne une liste, même lorsqu'un identifiant est fourni.
   */
  static async getParc(
    requestedByUserId,
    companyId = null,
    btEnabled = null
  ) {
    const demandeurId = CompanyDAL._requirePositiveInt(
      requestedByUserId,
      'requestedByUserId'
    );

    const entrepriseId = companyId == null
      ? null
      : CompanyDAL._requirePositiveInt(companyId, 'companyId');

    const btActif = CompanyDAL._parseBoolean(
      btEnabled,
      'btEnabled',
      true
    );

    const result = await CompanyDAL._execute(
      'dbo.uspObtenirEntrepriseParc',
      [
        ['demandeurId', sql.Int, demandeurId],
        ['entrepriseId', sql.Int, entrepriseId],
        ['btActif', sql.Bit, btActif]
      ]
    );

    return (result.recordset || []).map(row => ({
      companyId: row.entrepriseId,
      vcCompanyName: row.vcNomEntreprise,
      vcRccm: row.vcRccm,
      vcEmail: row.vcEmail,
      vcPhoneNumber: row.vcNumeroTelephone,
      vcCurrency: row.vcDevise,
      btEnabled: Boolean(row.btActif),
      dtCreatedAt: row.dtCreation,
      iNombreBoutiques: row.iNombreBoutiques,
      iNombreUtilisateurs: row.iNombreUtilisateurs,
      iNombreProduits: row.iNombreProduits,
      dtDerniereVente: row.dtDerniereVente,
      btInitialisee: Boolean(row.btInitialisee),
      inscriptionOrigineId: row.inscriptionOrigineId
    }));
  }

  /**
   * Entreprise accessible par l'utilisateur.
   *
   * SUPER_ADMIN : liste vide.
   * ADMIN, MANAGER, CASHIER : leur entreprise.
   */
  static async getByUserId(userId) {

    const demandeurId = CompanyDAL._requirePositiveInt(
      userId,
      'userId'
    );

    const result = await CompanyDAL._execute(
      'dbo.uspListerEntreprisesUtilisateur',
      [
        ['demandeurId', sql.Int, demandeurId]
      ]
    );

    return (result.recordset || []).map(
      row => CompanyDAL._mapCompany(row)
    );
  }

  /**
   * Consultation d'une entreprise.
   */
  static async findById(
    companyId,
    requestedByUserId
  ) {

    const entrepriseId = CompanyDAL._requirePositiveInt(
      companyId,
      'companyId'
    );

    const demandeurId = CompanyDAL._requirePositiveInt(
      requestedByUserId,
      'requestedByUserId'
    );

    const result = await CompanyDAL._execute(
      'dbo.uspObtenirEntrepriseParId',
      [
        ['demandeurId', sql.Int, demandeurId],
        ['entrepriseId', sql.Int, entrepriseId]
      ]
    );

    return CompanyDAL._mapCompany(
      result.recordset?.[0]
    );
  }

  /**
   * Modification partielle des informations.
   *
   * Le statut et la devise ne sont pas modifiables
   * par cette méthode.
   */
  static async update(
    companyId,
    data,
    requestedByUserId
  ) {

    const entrepriseId = CompanyDAL._requirePositiveInt(
      companyId,
      'companyId'
    );

    const demandeurId = CompanyDAL._requirePositiveInt(
      requestedByUserId,
      'requestedByUserId'
    );

    if (
      !data ||
      typeof data !== 'object' ||
      Array.isArray(data)
    ) {
      throw CompanyDAL._createError(
        'Données de modification invalides.',
        400
      );
    }

    const allowedFields = [
      'vcCompanyName',
      'vcRccm',
      'vcPhoneNumber',
      'vcEmail',
      'vcAddress',
      'vcLogoUrl'
    ];

    for (const field of Object.keys(data)) {

      if (!allowedFields.includes(field)) {
        throw CompanyDAL._createError(
          `Le champ ${field} ne peut pas être modifié ici.`,
          400
        );
      }
    }

    const vcNomEntreprise = CompanyDAL._validateText(
      data.vcCompanyName,
      'Nom entreprise',
      60,
      true
    );

    const vcRccm = CompanyDAL._validateText(
      data.vcRccm,
      'RCCM',
      50
    );

    const vcNumeroTelephone = CompanyDAL._validateText(
      data.vcPhoneNumber,
      'Téléphone',
      20
    );

    const vcEmail = CompanyDAL._validateText(
      data.vcEmail,
      'Email',
      100
    );

    const vcAdresse = CompanyDAL._validateText(
      data.vcAddress,
      'Adresse',
      150
    );

    const vcUrlLogo = CompanyDAL._validateText(
      data.vcLogoUrl,
      'Logo',
      255
    );

    if (
      vcEmail &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(vcEmail)
    ) {
      throw CompanyDAL._createError(
        'Adresse email invalide.',
        400
      );
    }

    if (
      [
        vcNomEntreprise,
        vcRccm,
        vcNumeroTelephone,
        vcEmail,
        vcAdresse,
        vcUrlLogo
      ].every(value => value === null)
    ) {
      throw CompanyDAL._createError(
        'Aucune information à modifier.',
        400
      );
    }

    const result = await CompanyDAL._execute(
      'dbo.uspModifierEntreprise',
      [
        ['demandeurId', sql.Int, demandeurId],

        ['entrepriseId', sql.Int, entrepriseId],

        ['vcNomEntreprise', sql.VarChar(60), vcNomEntreprise],

        ['vcRccm', sql.VarChar(50), vcRccm],

        ['vcNumeroTelephone', sql.VarChar(20), vcNumeroTelephone],

        ['vcEmail', sql.NVarChar(100), vcEmail],

        ['vcAdresse', sql.VarChar(150), vcAdresse],

        ['vcUrlLogo', sql.VarChar(255), vcUrlLogo]
      ]
    );

    return CompanyDAL._mapCompany(
      result.recordset?.[0]
    );
  }

  /**
   * Activation ou désactivation logique.
   *
   * SUPER_ADMIN uniquement.
   */
  static async setActive(
    companyId,
    btEnabled,
    requestedByUserId
  ) {

    const entrepriseId = CompanyDAL._requirePositiveInt(
      companyId,
      'companyId'
    );

    const demandeurId = CompanyDAL._requirePositiveInt(
      requestedByUserId,
      'requestedByUserId'
    );

    const btActif = CompanyDAL._parseBoolean(
      btEnabled,
      'btEnabled'
    );

    const result = await CompanyDAL._execute(
      'dbo.uspModifierStatutEntreprise',
      [
        ['demandeurId', sql.Int, demandeurId],
        ['entrepriseId', sql.Int, entrepriseId],
        ['btActif', sql.Bit, btActif]
      ]
    );

    const row = result.recordset?.[0];

    if (!row || !row.btSucces) {

      throw CompanyDAL._createError(
        'Résultat inattendu lors de la modification du statut.',
        500
      );
    }

    return {
      companyId: row.entrepriseId,

      previousStatus: Boolean(row.btAncienStatut),

      btEnabled: Boolean(row.btActif),

      btModified: Boolean(row.btModification),

      success: Boolean(row.btSucces),

      message: row.vcMessage
    };
  }

  /**
   * Désactivation logique.
   *
   * Méthode conservée pour la compatibilité.
   * Une entreprise déjà inactive retourne également true.
   */
  static async softDelete(
    companyId,
    requestedByUserId
  ) {

    const result = await CompanyDAL.setActive(
      companyId,
      false,
      requestedByUserId
    );

    return result.success;
  }
}

module.exports = CompanyDAL;