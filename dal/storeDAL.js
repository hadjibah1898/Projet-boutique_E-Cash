/**
 * @file storeDAL.js
 * @description Gestion des boutiques - GestionsBoutiquesV3.
 *
 * ACCES EXCLUSIF VIA PROCEDURES STOCKEES.
 *
 * Regles :
 * - Isolation stricte par entreprise.
 * - Creation reservee a l'ADMIN.
 * - Nombre de boutiques illimite.
 * - Conservation des boutiques desactivees.
 * - Aucune suppression physique.
 * - Aucun SQL inline.
 *
 * @module DAL/Store
 */

const { sql, poolPromise } = require("../config/db");

class StoreDAL {
  /* ========================================================
       1. GESTION DES ERREURS
       ======================================================== */

  static _createError(message, statusCode = 400) {
    const error = new Error(message);

    error.status = statusCode;
    error.statusCode = statusCode;

    return error;
  }

  static _mapSqlError(err) {
    if (!err) {
      return err;
    }

    const errorNumber = Number(err.number ?? err.originalError?.info?.number);

    const errorGroups = {
      // Parametres invalides
      400: [
        51500, 51501, 51502, 51503, 51504, 51511,

        51520, 51521,

        51530, 51531, 51532,

        51540, 51541, 51542, 51543, 51544,

        51560, 51561, 51562, 51563,
      ],

      // Authentification invalide
      401: [51505, 51522, 51533, 51545, 51564],

      // Acces interdit
      403: [
        51506, 51508, 51510,

        51523, 51525,

        51534, 51536,

        51546, 51548, 51550,

        51565, 51567, 51569,
      ],

      // Ressource introuvable
      404: [51538, 51551, 51570],

      // Conflits metier
      409: [
        51507, 51509, 51512, 51513, 51514,

        51524, 51526,

        51535, 51537,

        51547, 51549,

        51566, 51568, 51571, 51572, 51573,
      ],
    };

    for (const [statusCode, numbers] of Object.entries(errorGroups)) {
      if (numbers.includes(errorNumber)) {
        const cleanError = this._createError(err.message, Number(statusCode));

        cleanError.sqlNumber = errorNumber;

        return cleanError;
      }
    }

    // Violation d'une contrainte unique SQL Server
    if ([2601, 2627].includes(errorNumber)) {
      const cleanError = this._createError(
        "Ce code boutique existe deja.",
        409,
      );

      cleanError.sqlNumber = errorNumber;

      return cleanError;
    }

    // Deadlock SQL Server
    if (errorNumber === 1205) {
      const cleanError = this._createError(
        "Une operation concurrente est en cours. Veuillez reessayer.",
        409,
      );

      cleanError.sqlNumber = errorNumber;

      return cleanError;
    }

    return err;
  }

  /* ========================================================
       2. VALIDATION DES IDENTIFIANTS
       ======================================================== */

  static _requirePositiveInt(value, fieldName) {
    let parsedValue;

    if (typeof value === "number") {
      parsedValue = value;
    } else if (typeof value === "string" && /^\d+$/.test(value.trim())) {
      parsedValue = Number(value.trim());
    } else {
      throw this._createError(`${fieldName} doit etre un entier positif.`, 400);
    }

    if (
      !Number.isInteger(parsedValue) ||
      parsedValue <= 0 ||
      parsedValue > 2147483647
    ) {
      throw this._createError(
        `${fieldName} doit etre un entier positif valide.`,
        400,
      );
    }

    return parsedValue;
  }

  /* ========================================================
       3. VALIDATION DES BOOLEENS
       ======================================================== */

  static _parseBoolean(value, fieldName, allowNull = false) {
    if (value === null || value === undefined) {
      if (allowNull) {
        return null;
      }

      throw this._createError(`${fieldName} est obligatoire.`, 400);
    }

    if (value === true || value === 1 || value === "1" || value === "true") {
      return true;
    }

    if (value === false || value === 0 || value === "0" || value === "false") {
      return false;
    }

    throw this._createError(`${fieldName} doit etre un booleen valide.`, 400);
  }

  /* ========================================================
       4. VALIDATION DES CHAINES
       ======================================================== */

  static _validateText(value, fieldName, maxLength, required = false) {
    if (value === null || value === undefined) {
      if (required) {
        throw this._createError(`${fieldName} est obligatoire.`, 400);
      }

      return null;
    }

    if (typeof value !== "string") {
      throw this._createError(
        `${fieldName} doit etre une chaine de caracteres.`,
        400,
      );
    }

    const normalizedValue = value.trim();

    if (required && normalizedValue.length === 0) {
      throw this._createError(`${fieldName} ne peut pas etre vide.`, 400);
    }

    if (normalizedValue.length > maxLength) {
      throw this._createError(
        `${fieldName} ne doit pas depasser ${maxLength} caracteres.`,
        400,
      );
    }

    return normalizedValue;
  }

  /* ========================================================
       5. VALIDATION DES OBJETS
       ======================================================== */

  static _requireObject(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw this._createError(
        "Les donnees de la boutique sont invalides.",
        400,
      );
    }
  }

  static _validateAllowedFields(data, allowedFields) {
    const unknownFields = Object.keys(data).filter(
      (field) => !allowedFields.includes(field),
    );

    if (unknownFields.length > 0) {
      throw this._createError(
        `Champs non autorises : ${unknownFields.join(", ")}.`,
        400,
      );
    }
  }

  /* ========================================================
       6. MAPPING DES TYPES DE BOUTIQUES

       Ancien backend :
       STORE / SECONDARY

       SQL Server V3 :
       MAGASIN_PRINCIPAL / SECONDAIRE
       ======================================================== */

  static _normalizeStoreType(value) {
    const code = this._validateText(
      value,
      "storeTypeCode",
      35,
      true,
    ).toUpperCase();

    const mappings = {
      STORE: "MAGASIN_PRINCIPAL",

      MAGASIN_PRINCIPAL: "MAGASIN_PRINCIPAL",

      CENTRALE: "MAGASIN_PRINCIPAL",

      PRINCIPALE: "MAGASIN_PRINCIPAL",

      SECONDARY: "SECONDAIRE",

      SECONDAIRE: "SECONDAIRE",
    };

    if (!Object.prototype.hasOwnProperty.call(mappings, code)) {
      throw this._createError("Type de boutique invalide.", 400);
    }

    return mappings[code];
  }

  static _mapStoreTypeToLegacy(code) {
    switch (code) {
      case "MAGASIN_PRINCIPAL":
        return "STORE";

      case "SECONDAIRE":
        return "SECONDARY";

      default:
        return code;
    }
  }

  /* ========================================================
       7. MAPPING DES RESULTATS SQL

       Conserve le format historique du backend.
       ======================================================== */

  static _mapStore(row) {
    if (!row) {
      return null;
    }

    return {
      storeId: row.boutiqueId,

      companyId: row.entrepriseId,

      storeTypeId: row.typeBoutiqueId,

      storeTypeCode: this._mapStoreTypeToLegacy(row.vcCodeTypeBoutique),

      // Code canonique de SQL Server V3
      vcCodeTypeBoutique: row.vcCodeTypeBoutique,

      vcStoreType: row.vcTypeBoutique,

      vcStoreCode: row.vcCodeBoutique,

      vcStoreName: row.vcNomBoutique,

      vcAddress: row.vcAdresse,

      createdByUserId: row.userId,

      btEnabled: row.btActif,

      dtCreatedAt: row.dtCreation,

      dtLastUpdated: row.dtLastUpdate,
    };
  }

  static _requireResult(row, message) {
    if (!row) {
      throw this._createError(message, 500);
    }

    return row;
  }

  /* ========================================================
       8. EXECUTION DES PROCEDURES STOCKEES

       Aucun request.query().
       Aucun SQL inline.
       ======================================================== */

  static async _execute(procedureName, parameters = []) {
    try {
      const pool = await poolPromise;

      const request = pool.request();

      for (const parameter of parameters) {
        request.input(parameter.name, parameter.type, parameter.value);
      }

      return await request.execute(procedureName);
    } catch (err) {
      throw this._mapSqlError(err);
    }
  }

  /* ========================================================
       9. CREATION D'UNE BOUTIQUE

       Procedure : uspCreerBoutique

       @param {Object} data
       @param {number} requestedByUserId
       @returns {Promise<Object>}
       ======================================================== */

  static async create(data, requestedByUserId) {
    this._requireObject(data);

    this._validateAllowedFields(data, [
      "companyId",
      "storeTypeCode",
      "vcStoreCode",
      "vcStoreName",
      "vcAddress",
      "createdByUserId",
    ]);

    const demandeurId = this._requirePositiveInt(
      requestedByUserId,
      "requestedByUserId",
    );

    const companyId = this._requirePositiveInt(data.companyId, "companyId");

    /*
     * createdByUserId est conserve pour compatibilite.
     * Il ne doit jamais remplacer l'identite authentifiee.
     */

    if (data.createdByUserId !== undefined) {
      const createdByUserId = this._requirePositiveInt(
        data.createdByUserId,
        "createdByUserId",
      );

      if (createdByUserId !== demandeurId) {
        throw this._createError("Identite du createur non autorisee.", 403);
      }
    }

    const storeTypeCode = this._normalizeStoreType(
      data.storeTypeCode === undefined ? "STORE" : data.storeTypeCode,
    );

    const vcStoreCode = this._validateText(
      data.vcStoreCode,
      "vcStoreCode",
      20,
      true,
    ).toUpperCase();

    const vcStoreName = this._validateText(
      data.vcStoreName,
      "vcStoreName",
      60,
      true,
    );

    const vcAddress = this._validateText(data.vcAddress, "vcAddress", 150);

    const result = await this._execute("dbo.uspCreerBoutique", [
      {
        name: "demandeurId",
        type: sql.Int,
        value: demandeurId,
      },
      {
        name: "entrepriseId",
        type: sql.Int,
        value: companyId,
      },
      {
        name: "vcCodeBoutique",
        type: sql.VarChar(20),
        value: vcStoreCode,
      },
      {
        name: "vcNomBoutique",
        type: sql.VarChar(60),
        value: vcStoreName,
      },
      {
        name: "vcAdresse",
        type: sql.VarChar(150),
        value: vcAddress,
      },
      {
        name: "vcCodeTypeBoutique",
        type: sql.VarChar(35),
        value: storeTypeCode,
      },
    ]);

    const row = this._requireResult(
      result.recordset?.[0],
      "La creation de la boutique n a retourne aucun resultat.",
    );

    return this._mapStore(row);
  }

  /* ========================================================
       10. LISTE DES BOUTIQUES D'UNE ENTREPRISE

       Procedure : uspListerBoutiquesEntreprise

       onlyActive = false : toutes les boutiques
       onlyActive = true  : boutiques actives

       Conserve le comportement historique.
       ======================================================== */

  static async getByCompanyId(
    companyId,
    onlyActive = false,
    requestedByUserId,
  ) {
    const activeOnly = this._parseBoolean(onlyActive, "onlyActive");

    return this.listByStatus(
      companyId,
      activeOnly ? true : null,
      requestedByUserId,
    );
  }

  /* ========================================================
       11. LISTE PAR STATUT

       btEnabled = null  : toutes
       btEnabled = true  : actives
       btEnabled = false : desactivees
       ======================================================== */

  static async listByStatus(companyId, btEnabled = null, requestedByUserId) {
    const demandeurId = this._requirePositiveInt(
      requestedByUserId,
      "requestedByUserId",
    );

    const entrepriseId = this._requirePositiveInt(companyId, "companyId");

    const btActif = this._parseBoolean(btEnabled, "btEnabled", true);

    const result = await this._execute("dbo.uspListerBoutiquesEntreprise", [
      {
        name: "demandeurId",
        type: sql.Int,
        value: demandeurId,
      },
      {
        name: "entrepriseId",
        type: sql.Int,
        value: entrepriseId,
      },
      {
        name: "btActif",
        type: sql.Bit,
        value: btActif,
      },
    ]);

    return (result.recordset || []).map((row) => this._mapStore(row));
  }

  /* ========================================================
       12. LISTE GENERALE

       Methode conservee pour compatibilite.

       companyId obligatoire.
       Aucune liste inter-entreprise.
       ======================================================== */

  static async listAll(companyId, onlyActive = false, requestedByUserId) {
    return this.getByCompanyId(companyId, onlyActive, requestedByUserId);
  }

  /* ========================================================
       13. CONSULTATION D'UNE BOUTIQUE

       Procedure : uspObtenirBoutiqueParId
       ======================================================== */

  static async findById(storeId, companyId, requestedByUserId) {
    const demandeurId = this._requirePositiveInt(
      requestedByUserId,
      "requestedByUserId",
    );

    const entrepriseId = this._requirePositiveInt(companyId, "companyId");

    const boutiqueId = this._requirePositiveInt(storeId, "storeId");

    const result = await this._execute("dbo.uspObtenirBoutiqueParId", [
      {
        name: "demandeurId",
        type: sql.Int,
        value: demandeurId,
      },
      {
        name: "entrepriseId",
        type: sql.Int,
        value: entrepriseId,
      },
      {
        name: "boutiqueId",
        type: sql.Int,
        value: boutiqueId,
      },
    ]);

    const row = this._requireResult(
      result.recordset?.[0],
      "La consultation n a retourne aucun resultat.",
    );

    return this._mapStore(row);
  }

  /* ========================================================
       14. MODIFICATION D'UNE BOUTIQUE

       Procedure : uspModifierBoutique

       Champs autorises :
       - vcStoreName
       - vcAddress

       Le statut est gere separement.
       ======================================================== */

  static async update(storeId, data, companyId, requestedByUserId) {
    this._requireObject(data);

    this._validateAllowedFields(data, ["vcStoreName", "vcAddress"]);

    const demandeurId = this._requirePositiveInt(
      requestedByUserId,
      "requestedByUserId",
    );

    const entrepriseId = this._requirePositiveInt(companyId, "companyId");

    const boutiqueId = this._requirePositiveInt(storeId, "storeId");

    let vcStoreName = null;

    let vcAddress = null;

    if (data.vcStoreName !== undefined && data.vcStoreName !== null) {
      vcStoreName = this._validateText(
        data.vcStoreName,
        "vcStoreName",
        60,
        true,
      );
    }

    if (data.vcAddress !== undefined && data.vcAddress !== null) {
      vcAddress = this._validateText(data.vcAddress, "vcAddress", 150);
    }

    if (vcStoreName === null && vcAddress === null) {
      throw this._createError("Aucune modification valide demandee.", 400);
    }

    const result = await this._execute("dbo.uspModifierBoutique", [
      {
        name: "demandeurId",
        type: sql.Int,
        value: demandeurId,
      },
      {
        name: "entrepriseId",
        type: sql.Int,
        value: entrepriseId,
      },
      {
        name: "boutiqueId",
        type: sql.Int,
        value: boutiqueId,
      },
      {
        name: "vcNomBoutique",
        type: sql.VarChar(60),
        value: vcStoreName,
      },
      {
        name: "vcAdresse",
        type: sql.VarChar(150),
        value: vcAddress,
      },
    ]);

    const row = this._requireResult(
      result.recordset?.[0],
      "La modification n a retourne aucun resultat.",
    );

    return this._mapStore(row);
  }

  /* ========================================================
       15. MODIFICATION DU STATUT

       Procedure : uspModifierStatutBoutique

       Aucune suppression physique.
       ======================================================== */

  static async setActive(storeId, btEnabled, companyId, requestedByUserId) {
    const demandeurId = this._requirePositiveInt(
      requestedByUserId,
      "requestedByUserId",
    );

    const entrepriseId = this._requirePositiveInt(companyId, "companyId");

    const boutiqueId = this._requirePositiveInt(storeId, "storeId");

    const btActif = this._parseBoolean(btEnabled, "btEnabled");

    const result = await this._execute("dbo.uspModifierStatutBoutique", [
      {
        name: "demandeurId",
        type: sql.Int,
        value: demandeurId,
      },
      {
        name: "entrepriseId",
        type: sql.Int,
        value: entrepriseId,
      },
      {
        name: "boutiqueId",
        type: sql.Int,
        value: boutiqueId,
      },
      {
        name: "btActif",
        type: sql.Bit,
        value: btActif,
      },
    ]);

    const row = this._requireResult(
      result.recordset?.[0],
      "La modification du statut n a retourne aucun resultat.",
    );

    if (!row.btSucces) {
      throw this._createError("La modification du statut a echoue.", 500);
    }

    return {
      storeId: row.boutiqueId,

      companyId: row.entrepriseId,

      previousStatus: row.btAncienStatut,

      btEnabled: row.btActif,

      btModified: row.btModification,

      success: Boolean(row.btSucces),

      message: row.vcMessage,
    };
  }

  /* ========================================================
       16. DESACTIVATION
       ======================================================== */

  static async deactivate(storeId, companyId, requestedByUserId) {
    return this.setActive(storeId, false, companyId, requestedByUserId);
  }

  /* ========================================================
       17. REACTIVATION
       ======================================================== */

  static async activate(storeId, companyId, requestedByUserId) {
    return this.setActive(storeId, true, companyId, requestedByUserId);
  }
}

module.exports = StoreDAL;
