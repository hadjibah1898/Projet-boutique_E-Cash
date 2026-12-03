
/**
 * @file productDAL.js
 * @description DAL du module M09 - Produits, catégories et stock initial.
 * @module DAL/Product
 * @version 3.0.0
 *
 * Accès exclusif aux données via les procédures stockées SQL Server V3.
 */

const { sql, poolPromise } = require('../config/db');

class ProductDAL {

  // ==================================================
  // 1. UTILITAIRES INTERNES
  // ==================================================

  /**
   * Conversion des erreurs métier SQL Server.
   */
  static _mapSqlError(err) {
    const number = err?.number ?? err?.originalError?.info?.number;

    if (number >= 52000 && number <= 52099) {
      const cleanErr = new Error(err.message);

      cleanErr.sqlNumber = number;
      cleanErr.number = number;

      return cleanErr;
    }

    return err;
  }

  /**
   * Validation du contexte obligatoire.
   */
  static _validateContext(context) {
    if (!context) {
      throw new Error('Contexte utilisateur obligatoire.');
    }

    const { demandeurId, entrepriseId, boutiqueId } = context;

    const identifiers = {
      demandeurId,
      entrepriseId,
      boutiqueId
    };

    for (const [name, value] of Object.entries(identifiers)) {
      if (
        !Number.isInteger(Number(value)) ||
        Number(value) <= 0 ||
        Number(value) > 2147483647
      ) {
        const err = new Error(`${name} est invalide.`);
        err.sqlNumber = 52000;
        throw err;
      }
    }
  }

  /**
   * Préparation d'une requête sécurisée.
   */
  static async _request(context) {
    ProductDAL._validateContext(context);

    const pool = await poolPromise;

    return pool.request()
      .input(
        'demandeurId',
        sql.Int,
        Number(context.demandeurId)
      )
      .input(
        'entrepriseId',
        sql.Int,
        Number(context.entrepriseId)
      )
      .input(
        'boutiqueId',
        sql.Int,
        Number(context.boutiqueId)
      );
  }

  /**
   * Conversion des lots en JSON.
   */
  static _serializeLots(lots) {
    if (lots === null || lots === undefined) {
      return null;
    }

    if (typeof lots === 'string') {
      return lots;
    }

    return JSON.stringify(lots);
  }

  /**
   * Retourne la première ligne du dernier jeu de résultats.
   */
  static _getOne(result) {
    const sets = result?.recordsets;

    if (sets && sets.length > 0) {
      const lastSet = sets[sets.length - 1];

      return lastSet?.[0] ?? null;
    }

    return result?.recordset?.[0] ?? null;
  }

  /**
   * Retourne une liste de résultats.
   */
  static _getList(result) {
    return result?.recordset ?? [];
  }

  /**
   * Vérification d'un statut obligatoire.
   */
  static _validateStatus(btActif) {
    if (
      btActif !== true &&
      btActif !== false &&
      btActif !== 0 &&
      btActif !== 1
    ) {
      const err = new Error('btActif doit être un booléen.');
      err.sqlNumber = 52003;
      throw err;
    }
  }

  // ==================================================
  // 2. GESTION DES CATEGORIES
  // ==================================================

  /**
   * Création d'une catégorie dans une boutique.
   */
  static async createCategory(data) {
    try {
      const request = await ProductDAL._request(data);

      const result = await request
        .input(
          'vcNomCategorie',
          sql.VarChar(sql.MAX),
          data.vcNomCategorie
        )
        .input(
          'vcDescription',
          sql.NVarChar(sql.MAX),
          data.vcDescription ?? null
        )
        .execute('dbo.uspCreerCategorieProduit');

      return ProductDAL._getOne(result);

    } catch (err) {
      throw ProductDAL._mapSqlError(err);
    }
  }

  /**
   * Liste des catégories d'une boutique.
   *
   * btActif = null : toutes les catégories.
   * btActif = true : catégories actives.
   * btActif = false : catégories désactivées.
   */
  static async listCategories(data) {
    try {
      const request = await ProductDAL._request(data);

      const result = await request
        .input(
          'btActif',
          sql.Bit,
          data.btActif ?? null
        )
        .execute('dbo.uspListerCategoriesProduit');

      return ProductDAL._getList(result);

    } catch (err) {
      throw ProductDAL._mapSqlError(err);
    }
  }

  /**
   * Modification d'une catégorie.
   */
  static async updateCategory(data) {
    try {
      const request = await ProductDAL._request(data);

      const result = await request
        .input(
          'categorieProduitId',
          sql.Int,
          data.categorieProduitId
        )
        .input(
          'vcNomCategorie',
          sql.VarChar(sql.MAX),
          data.vcNomCategorie
        )
        .input(
          'vcDescription',
          sql.NVarChar(sql.MAX),
          data.vcDescription ?? null
        )
        .execute('dbo.uspModifierCategorieProduit');

      return ProductDAL._getOne(result);

    } catch (err) {
      throw ProductDAL._mapSqlError(err);
    }
  }

  /**
   * Activation ou désactivation d'une catégorie.
   */
  static async updateCategoryStatus(data) {
    try {
      ProductDAL._validateStatus(data.btActif);

      const request = await ProductDAL._request(data);

      const result = await request
        .input(
          'categorieProduitId',
          sql.Int,
          data.categorieProduitId
        )
        .input(
          'btActif',
          sql.Bit,
          data.btActif
        )
        .execute('dbo.uspModifierStatutCategorieProduit');

      return ProductDAL._getOne(result);

    } catch (err) {
      throw ProductDAL._mapSqlError(err);
    }
  }

  // ==================================================
  // 3. GESTION DES PRODUITS
  // ==================================================

  /**
   * Création d'un produit.
   *
   * Trois possibilités :
   * - Produit sans stock initial.
   * - Produit avec stock initial simple.
   * - Produit avec plusieurs lots initiaux.
   *
   * SQL Server gère l'intégralité de la transaction.
   */
  static async create(data) {
    try {
      const request = await ProductDAL._request(data);

      const result = await request
        .input(
          'categorieProduitId',
          sql.Int,
          data.categorieProduitId
        )
        .input(
          'vcCodeProduit',
          sql.VarChar(sql.MAX),
          data.vcCodeProduit
        )
        .input(
          'vcNomProduit',
          sql.VarChar(sql.MAX),
          data.vcNomProduit
        )
        .input(
          'vcDescription',
          sql.VarChar(sql.MAX),
          data.vcDescription ?? null
        )
        .input(
          'vcCodeBarre',
          sql.VarChar(sql.MAX),
          data.vcCodeBarre ?? null
        )
        .input(
          'vcUrlImage',
          sql.VarChar(sql.MAX),
          data.vcUrlImage ?? null
        )
        .input(
          'dcPrixVente',
          sql.Decimal(18, 2),
          data.dcPrixVente
        )
        .input(
          'dcSeuilAlerteDefaut',
          sql.Decimal(18, 3),
          data.dcSeuilAlerteDefaut ?? 0
        )
        .input(
          'uniteMesureId',
          sql.Int,
          data.uniteMesureId ?? null
        )
        .input(
          'dcQuantiteInitiale',
          sql.Decimal(18, 3),
          data.dcQuantiteInitiale ?? null
        )
        .input(
          'dcCoutInitial',
          sql.Decimal(18, 2),
          data.dcCoutInitial ?? null
        )
        .input(
          'dtPeremptionInitiale',
          sql.Date,
          data.dtPeremptionInitiale ?? null
        )
        .input(
          'lotsJson',
          sql.NVarChar(sql.MAX),
          ProductDAL._serializeLots(data.lotsJson)
        )
        .execute('dbo.uspCreerProduit');

      // La procédure peut retourner plusieurs jeux
      // de résultats lorsque le stock est initialisé.
      // Le dernier contient les informations du produit.

      return ProductDAL._getOne(result);

    } catch (err) {
      throw ProductDAL._mapSqlError(err);
    }
  }

  /**
   * Liste des produits d'une boutique.
   */
  static async listProducts(data) {
    try {
      const request = await ProductDAL._request(data);

      const result = await request
        .input(
          'btActif',
          sql.Bit,
          data.btActif ?? null
        )
        .input(
          'categorieProduitId',
          sql.Int,
          data.categorieProduitId ?? null
        )
        .execute('dbo.uspListerProduits');

      return ProductDAL._getList(result);

    } catch (err) {
      throw ProductDAL._mapSqlError(err);
    }
  }

  /**
   * Récupération d'un produit par son identifiant.
   */
  static async findById(data) {
    try {
      const request = await ProductDAL._request(data);

      const result = await request
        .input(
          'produitId',
          sql.BigInt,
          data.produitId
        )
        .execute('dbo.uspObtenirProduitParId');

      return ProductDAL._getOne(result);

    } catch (err) {
      throw ProductDAL._mapSqlError(err);
    }
  }

  /**
   * Modification des informations d'un produit.
   *
   * Cette méthode ne modifie pas directement le stock.
   */
  static async update(data) {
    try {
      const request = await ProductDAL._request(data);

      const result = await request
        .input(
          'produitId',
          sql.BigInt,
          data.produitId
        )
        .input(
          'categorieProduitId',
          sql.Int,
          data.categorieProduitId
        )
        .input(
          'vcCodeProduit',
          sql.VarChar(sql.MAX),
          data.vcCodeProduit
        )
        .input(
          'vcNomProduit',
          sql.VarChar(sql.MAX),
          data.vcNomProduit
        )
        .input(
          'vcDescription',
          sql.VarChar(sql.MAX),
          data.vcDescription ?? null
        )
        .input(
          'vcCodeBarre',
          sql.VarChar(sql.MAX),
          data.vcCodeBarre ?? null
        )
        .input(
          'vcUrlImage',
          sql.VarChar(sql.MAX),
          data.vcUrlImage ?? null
        )
        .input(
          'dcPrixVente',
          sql.Decimal(18, 2),
          data.dcPrixVente
        )
        .input(
          'dcSeuilAlerteDefaut',
          sql.Decimal(18, 3),
          data.dcSeuilAlerteDefaut
        )
        .input(
          'uniteMesureId',
          sql.Int,
          data.uniteMesureId ?? null
        )
        .execute('dbo.uspModifierProduit');

      return ProductDAL._getOne(result);

    } catch (err) {
      throw ProductDAL._mapSqlError(err);
    }
  }

  /**
   * Activation ou désactivation d'un produit.
   */
  static async updateStatus(data) {
    try {
      ProductDAL._validateStatus(data.btActif);

      const request = await ProductDAL._request(data);

      const result = await request
        .input(
          'produitId',
          sql.BigInt,
          data.produitId
        )
        .input(
          'btActif',
          sql.Bit,
          data.btActif
        )
        .execute('dbo.uspModifierStatutProduit');

      return ProductDAL._getOne(result);

    } catch (err) {
      throw ProductDAL._mapSqlError(err);
    }
  }

  /**
   * Désactivation logique d'un produit.
   *
   * Aucune suppression physique.
   */
  static async softDelete(data) {
    return ProductDAL.updateStatus({
      ...data,
      btActif: false
    });
  }

  /**
   * Réactivation d'un produit.
   */
  static async reactivate(data) {
    return ProductDAL.updateStatus({
      ...data,
      btActif: true
    });
  }

  // ==================================================
  // 4. INITIALISATION DU STOCK
  // ==================================================

  /**
   * Initialise le stock d'un produit existant.
   *
   * Autorisé uniquement si :
   * - Le stock disponible est égal à zéro.
   * - Aucun mouvement de stock n'existe.
   * - Aucun lot n'existe.
   *
   * Ces règles sont contrôlées par SQL Server.
   */
  static async initializeStock(data) {
    try {
      const request = await ProductDAL._request(data);

      const result = await request
        .input(
          'produitId',
          sql.BigInt,
          data.produitId
        )
        .input(
          'dcQuantite',
          sql.Decimal(18, 3),
          data.dcQuantite ?? null
        )
        .input(
          'dcPrixAchatUnitaire',
          sql.Decimal(18, 2),
          data.dcPrixAchatUnitaire ?? null
        )
        .input(
          'dtPeremption',
          sql.Date,
          data.dtPeremption ?? null
        )
        .input(
          'lotsJson',
          sql.NVarChar(sql.MAX),
          ProductDAL._serializeLots(data.lotsJson)
        )
        .execute('dbo.uspInitialiserStockProduit');

      return ProductDAL._getOne(result);

    } catch (err) {
      throw ProductDAL._mapSqlError(err);
    }
  }

  // ==================================================
  // 5. GESTION DES LOTS
  // ==================================================

  /**
   * Liste des lots d'un produit.
   *
   * Le tri par date de péremption est effectué
   * directement par SQL Server.
   */
  static async getProductLots(data) {
    try {
      const request = await ProductDAL._request(data);

      const result = await request
        .input(
          'produitId',
          sql.BigInt,
          data.produitId
        )
        .input(
          'btActif',
          sql.Bit,
          data.btActif ?? null
        )
        .execute('dbo.uspListerLotsProduit');

      return ProductDAL._getList(result);

    } catch (err) {
      throw ProductDAL._mapSqlError(err);
    }
  }
}

module.exports = ProductDAL;
