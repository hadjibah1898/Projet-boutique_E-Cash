
/**
 * @file companyController.js
 * @description Gestion des entreprises - GestionsBoutiquesV3.
 *
 * @module Controllers/Company
 */

const CompanyDAL = require('../dal/companyDAL');
const asyncHandler = require('../middleware/asyncHandler');


/**
 * Création d'une erreur HTTP.
 */
function createError(message, status) {

  const err = new Error(message);

  err.status = status;
  err.statusCode = status;

  return err;
}


/**
 * Validation stricte d'un identifiant.
 */
function parseId(value, fieldName) {

  const validType =
    typeof value === 'number' ||
    (
      typeof value === 'string' &&
      /^\d+$/.test(value)
    );

  if (!validType) {

    throw createError(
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

    throw createError(
      `${fieldName} doit être un entier positif.`,
      400
    );
  }

  return id;
}


/**
 * Récupération de l'utilisateur authentifié.
 */
function getRequester(req) {

  if (!req.user || !req.user.userId) {

    throw createError(
      'Utilisateur non authentifié.',
      401
    );
  }

  return parseId(
    req.user.userId,
    'userId'
  );
}


/**
 * Vérification du rôle.
 */
function ensureRole(req, allowedRoles) {

  if (!allowedRoles.includes(req.user?.roleCode)) {

    throw createError(
      'Accès refusé pour ce rôle.',
      403
    );
  }
}


/**
 * Vérification du périmètre entreprise.
 */
function ensureCompanyAccess(req, companyId) {

  ensureRole(req, [
    'SUPER_ADMIN',
    'ADMIN',
    'MANAGER',
    'CASHIER'
  ]);

  if (req.user.roleCode === 'SUPER_ADMIN') {
    return;
  }

  if (
    !req.user.companyId ||
    Number(req.user.companyId) !== companyId
  ) {

    throw createError(
      'Accès refusé à cette entreprise.',
      403
    );
  }
}


/**
 * Validation du corps de la requête.
 */
function ensureValidBody(body) {

  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body)
  ) {

    throw createError(
      'Corps de requête invalide.',
      400
    );
  }
}


/**
 * Création directe interdite.
 *
 * POST /api/companies
 */
exports.create = asyncHandler(async (req, res) => {

  getRequester(req);

  return res.status(403).json({

    success: false,

    message:
      "La création directe d'une entreprise est interdite. " +
      "Utilisez le processus d'inscription administrateur."
  });
});


/**
 * Liste globale des entreprises.
 *
 * GET /api/companies
 *
 * GET /api/companies?btEnabled=true
 * GET /api/companies?btEnabled=false
 */
exports.getAll = asyncHandler(async (req, res) => {

  const requestedByUserId = getRequester(req);

  ensureRole(req, ['SUPER_ADMIN']);

  const btEnabled = req.query.btEnabled;

  const companies = await CompanyDAL.getAll(
    requestedByUserId,
    btEnabled
  );

  return res.json({
    success: true,
    data: companies
  });
});


/**
 * ============================================================
 * NOUVEAU : CONSULTATION DU PARC DES ENTREPRISES
 * ============================================================
 *
 * SUPER_ADMIN uniquement.
 *
 * GET /api/companies/parc
 * GET /api/companies/parc?active=true
 * GET /api/companies/parc?active=false
 *
 * Utilise :
 * dbo.uspObtenirEntrepriseParc
 * dbo.vwEntrepriseParc
 *
 * Retourne les informations administratives
 * et les indicateurs de supervision.
 */
exports.getParc = asyncHandler(async (req, res) => {

  const requestedByUserId = getRequester(req);

  ensureRole(req, ['SUPER_ADMIN']);

  const btEnabled = req.query.active;

  const companies = await CompanyDAL.getParc(
    requestedByUserId,
    null,
    btEnabled
  );

  return res.json({

    success: true,

    data: companies
  });
});


/**
 * ============================================================
 * NOUVEAU : FICHE DETAILLEE D'UNE ENTREPRISE
 * ============================================================
 *
 * SUPER_ADMIN uniquement.
 *
 * GET /api/companies/parc/:companyId
 *
 * Consultation d'une entreprise active ou inactive.
 */
exports.getParcById = asyncHandler(async (req, res) => {

  const requestedByUserId = getRequester(req);

  ensureRole(req, ['SUPER_ADMIN']);

  const companyId = parseId(
    req.params.companyId,
    'companyId'
  );

  const companies = await CompanyDAL.getParc(
    requestedByUserId,
    companyId,
    null
  );

  const company = companies[0];

  if (!company) {

    return res.status(404).json({

      success: false,

      message: 'Entreprise introuvable.'
    });
  }

  return res.json({

    success: true,

    data: company
  });
});


/**
 * Entreprise de l'utilisateur authentifié.
 *
 * GET /api/companies/mine
 */
exports.getMine = asyncHandler(async (req, res) => {

  const requestedByUserId = getRequester(req);

  ensureRole(req, [
    'SUPER_ADMIN',
    'ADMIN',
    'MANAGER',
    'CASHIER'
  ]);

  const companies = await CompanyDAL.getByUserId(
    requestedByUserId
  );

  return res.json({
    success: true,
    data: companies
  });
});


/**
 * Consultation d'une entreprise.
 *
 * GET /api/companies/:companyId
 */
exports.getOne = asyncHandler(async (req, res) => {

  const requestedByUserId = getRequester(req);

  const companyId = parseId(
    req.params.companyId,
    'companyId'
  );

  ensureCompanyAccess(req, companyId);

  const company = await CompanyDAL.findById(
    companyId,
    requestedByUserId
  );

  if (!company) {

    return res.status(404).json({
      success: false,
      message: 'Entreprise introuvable.'
    });
  }

  return res.json({
    success: true,
    data: company
  });
});


/**
 * Modification des informations administratives.
 *
 * PUT /api/companies/:companyId
 */
exports.update = asyncHandler(async (req, res) => {

  const requestedByUserId = getRequester(req);

  ensureRole(req, [
    'SUPER_ADMIN',
    'ADMIN'
  ]);

  const companyId = parseId(
    req.params.companyId,
    'companyId'
  );

  ensureCompanyAccess(req, companyId);

  ensureValidBody(req.body);

  const company = await CompanyDAL.update(
    companyId,
    req.body,
    requestedByUserId
  );

  if (!company) {

    return res.status(404).json({
      success: false,
      message: 'Entreprise introuvable.'
    });
  }

  return res.json({

    success: true,

    message: 'Entreprise modifiée avec succès.',

    data: company
  });
});


/**
 * Désactivation logique.
 *
 * DELETE /api/companies/:companyId
 *
 * Aucune suppression physique.
 */
exports.remove = asyncHandler(async (req, res) => {

  const requestedByUserId = getRequester(req);

  ensureRole(req, ['SUPER_ADMIN']);

  const companyId = parseId(
    req.params.companyId,
    'companyId'
  );

  const result = await CompanyDAL.setActive(
    companyId,
    false,
    requestedByUserId
  );

  return res.json({

    success: true,

    message: result.message,

    data: result
  });
});


/**
 * Activation ou désactivation.
 *
 * PATCH /api/companies/:companyId/status
 *
 * Body :
 * {
 *   "btEnabled": true
 * }
 */
exports.setActive = asyncHandler(async (req, res) => {

  const requestedByUserId = getRequester(req);

  ensureRole(req, ['SUPER_ADMIN']);

  const companyId = parseId(
    req.params.companyId,
    'companyId'
  );

  ensureValidBody(req.body);

  const fields = Object.keys(req.body);

  if (
    fields.length !== 1 ||
    fields[0] !== 'btEnabled'
  ) {

    throw createError(
      'Seul le champ btEnabled est autorisé.',
      400
    );
  }

  const { btEnabled } = req.body;

  if (typeof btEnabled !== 'boolean') {

    throw createError(
      'btEnabled doit être true ou false.',
      400
    );
  }

  const result = await CompanyDAL.setActive(
    companyId,
    btEnabled,
    requestedByUserId
  );

  return res.json({

    success: true,

    message: result.message,

    data: result
  });
});
