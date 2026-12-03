/**
 * @file createSuperAdmin.js
 * @description Création manuelle du premier SUPER_ADMIN.
 * @database GestionsBoutiquesV3
 * @procedure dbo.uspAmorcerSuperAdmin
 *
 * Exécution :
 * node scripts/createSuperAdmin.js
 */

require("dotenv").config();

const bcrypt = require("bcrypt");
const readline = require("readline");

const BCRYPT_ROUNDS = 10;
const DATABASE_NAME = "GestionsBoutiquesV3";

let pool = null;

// ==========================================
// 1. SAISIE DES INFORMATIONS
// ==========================================

function demander(question) {
  return new Promise((resolve) => {
    const interfaceSaisie = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    interfaceSaisie.question(question, (reponse) => {
      interfaceSaisie.close();
      resolve(reponse.trim());
    });
  });
}

// ==========================================
// 2. SAISIE MASQUEE DU MOT DE PASSE
// ==========================================

function demanderMotDePasse(question) {
  return new Promise((resolve, reject) => {
    const entree = process.stdin;
    const sortie = process.stdout;

    if (!entree.isTTY || !entree.setRawMode) {
      reject(new Error("Un terminal interactif est nécessaire."));
      return;
    }

    let motDePasse = "";

    const ancienMode = Boolean(entree.isRaw);

    readline.emitKeypressEvents(entree);

    function nettoyer() {
      entree.removeListener("keypress", gererTouche);
      entree.setRawMode(ancienMode);
      entree.pause();
    }

    function gererTouche(caractere, touche = {}) {
      // Annulation avec CTRL + C.

      if (touche.ctrl && touche.name === "c") {
        nettoyer();
        sortie.write("\n");

        reject(new Error("Opération annulée."));

        return;
      }

      // Validation avec Entrée.

      if (touche.name === "return" || touche.name === "enter") {
        nettoyer();
        sortie.write("\n");

        resolve(motDePasse);

        return;
      }

      // Suppression du dernier caractère.

      if (touche.name === "backspace") {
        if (motDePasse.length > 0) {
          const caracteres = Array.from(motDePasse);

          caracteres.pop();

          motDePasse = caracteres.join("");

          sortie.write("\b \b");
        }

        return;
      }

      // Ignorer les touches de contrôle.

      if (
        touche.ctrl ||
        touche.meta ||
        !caractere ||
        /[\x00-\x1F\x7F]/.test(caractere)
      ) {
        return;
      }

      // Ajouter les caractères et afficher
      // uniquement des astérisques.

      motDePasse += caractere;

      sortie.write("*".repeat(Array.from(caractere).length));
    }

    sortie.write(question);

    entree.setRawMode(true);

    entree.on("keypress", gererTouche);

    entree.resume();
  });
}

// ==========================================
// 3. VALIDATION DES INFORMATIONS
// ==========================================

function validerInformations({
  nom,
  prenom,
  email,
  telephone,
  motDePasse,
  confirmation,
}) {
  if (!nom || nom.length > 50) {
    throw new Error("Le nom est obligatoire (50 caractères maximum).");
  }

  if (!prenom || prenom.length > 50) {
    throw new Error("Le prénom est obligatoire (50 caractères maximum).");
  }

  if (!email && !telephone) {
    throw new Error("Un email ou un téléphone est obligatoire.");
  }

  if (
    email &&
    (email.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
  ) {
    throw new Error("Adresse email invalide.");
  }

  if (
    telephone &&
    (telephone.length > 20 || !/^\+?[0-9]{8,15}$/.test(telephone))
  ) {
    throw new Error("Numéro de téléphone invalide.");
  }

  if (!motDePasse || Array.from(motDePasse).length < 12) {
    throw new Error("Le mot de passe doit contenir au moins 12 caractères.");
  }

  if (Buffer.byteLength(motDePasse, "utf8") > 72) {
    throw new Error("Le mot de passe dépasse la limite BCrypt de 72 octets.");
  }

  if (motDePasse !== confirmation) {
    throw new Error("Les mots de passe ne correspondent pas.");
  }
}

// ==========================================
// 4. CREATION DU SUPER ADMIN
// ==========================================

async function createSuperAdmin() {
  let transaction = null;
  let transactionActive = false;

  try {
    console.log("\n====================================");
    console.log(" CREATION DU PREMIER SUPER_ADMIN");
    console.log("====================================\n");

    // Vérification de la base configurée.

    if (process.env.DB_DATABASE !== DATABASE_NAME) {
      throw new Error(`La base cible doit être ${DATABASE_NAME}.`);
    }

    if (!process.stdin.isTTY) {
      throw new Error(
        "Ce script doit être exécuté dans un terminal interactif.",
      );
    }

    // ======================================
    // 5. SAISIE DES INFORMATIONS
    // ======================================

    const nom = await demander("Nom : ");

    const prenom = await demander("Prénom : ");

    const email = (await demander("Email : ")).toLowerCase();

    const telephone = await demander("Téléphone (facultatif) : ");

    const motDePasse = await demanderMotDePasse("Mot de passe : ");

    const confirmation = await demanderMotDePasse(
      "Confirmer le mot de passe : ",
    );

    validerInformations({
      nom,
      prenom,
      email,
      telephone,
      motDePasse,
      confirmation,
    });

    // ======================================
    // 6. CONFIRMATION DE LA CREATION
    // ======================================

    console.log("\n--- Informations du compte ---");

    console.log(`Nom         : ${nom}`);
    console.log(`Prénom      : ${prenom}`);
    console.log(`Email       : ${email || "Non renseigné"}`);
    console.log(`Téléphone   : ${telephone || "Non renseigné"}`);
    console.log("Rôle        : SUPER_ADMIN");
    console.log("Entreprise  : Aucune");
    console.log("Boutique    : Aucune");
    console.log(`Base        : ${DATABASE_NAME}`);

    const accord = await demander("\nConfirmer la création (OUI/NON) : ");

    if (accord.toUpperCase() !== "OUI") {
      console.log("\nCréation annulée.");

      return;
    }

    // ======================================
    // 7. HACHAGE DU MOT DE PASSE
    // ======================================

    const motDePasseHash = await bcrypt.hash(motDePasse, BCRYPT_ROUNDS);

    console.log("\n[SECURITE] Mot de passe haché.");

    // ======================================
    // 8. CONNEXION SQL SERVER
    // ======================================

    const { sql, poolPromise } = require("../config/db");

    pool = await poolPromise;

    console.log("[SQL] Connexion établie.");

    // Transaction externe de sécurité.

    transaction = new sql.Transaction(pool);

    transaction.on("rollback", () => {
      transactionActive = false;
    });

    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

    transactionActive = true;

    // ======================================
    // 9. VERIFICATIONS AVANT CREATION
    // ======================================

    const verification = await transaction.request().query(`
                SELECT
                    DB_NAME() AS vcNomBase,

                    CASE
                        WHEN IS_SRVROLEMEMBER('sysadmin') = 1
                          OR IS_ROLEMEMBER('db_owner') = 1
                        THEN 1
                        ELSE 0
                    END AS btAdministrateurSQL,

                    (
                        SELECT COUNT_BIG(*)
                        FROM dbo.tblUtilisateur
                            WITH (UPDLOCK, HOLDLOCK)
                    ) AS nombreUtilisateurs,

                    (
                        SELECT COUNT_BIG(*)
                        FROM dbo.tblUtilisateurRoleGlobal
                            WITH (UPDLOCK, HOLDLOCK)
                    ) AS nombreAffectationsGlobales,

                    (
                        SELECT COUNT(*)
                        FROM dbo.tblRefRole
                            WITH (UPDLOCK, HOLDLOCK)
                        WHERE vcCode = 'SUPER_ADMIN'
                          AND entrepriseId IS NULL
                          AND btPlateforme = 1
                          AND btActif = 1
                    ) AS nombreRolesSuperAdmin;
            `);

    const etat = verification.recordset?.[0];

    if (!etat) {
      throw new Error("Impossible de vérifier la base de données.");
    }

    if (etat.vcNomBase !== DATABASE_NAME) {
      throw new Error("La connexion ne pointe pas vers la bonne base.");
    }

    if (Number(etat.btAdministrateurSQL) !== 1) {
      throw new Error(
        "Cette opération nécessite un administrateur SQL autorisé.",
      );
    }

    if (Number(etat.nombreRolesSuperAdmin) !== 1) {
      throw new Error("Le rôle SUPER_ADMIN est absent, inactif ou ambigu.");
    }

    if (
      Number(etat.nombreUtilisateurs) !== 0 ||
      Number(etat.nombreAffectationsGlobales) !== 0
    ) {
      throw new Error(
        "Amorçage refusé : la base contient déjà des utilisateurs ou des affectations globales.",
      );
    }

    console.log("[SQL] Base et rôle vérifiés.");

    // ======================================
    // 10. EXECUTION DE LA PROCEDURE ORIGINALE
    // ======================================

    const resultat = await transaction
      .request()

      .input("vcNom", sql.VarChar(50), nom)

      .input("vcPrenom", sql.VarChar(50), prenom)

      .input("vcMotDePasseHash", sql.VarChar(255), motDePasseHash)

      .input("vcEmail", sql.VarChar(100), email || null)

      .input("vcTelephone", sql.VarChar(20), telephone || null)

      .output("utilisateurId", sql.Int, null)

      .execute("dbo.uspAmorcerSuperAdmin");

    const utilisateurId = Number(resultat.output?.utilisateurId);

    const compteRendu = resultat.recordset?.[0];

    if (!Number.isInteger(utilisateurId) || utilisateurId <= 0) {
      throw new Error("La procédure n’a pas retourné un identifiant valide.");
    }

    if (Number(compteRendu?.utilisateurId) !== utilisateurId) {
      throw new Error("Incohérence dans l’identifiant retourné.");
    }

    if (Number(compteRendu?.iSuperAdminsActifs) !== 1) {
      throw new Error("Le nombre de SUPER_ADMIN retourné est incorrect.");
    }

    console.log("[SQL] Procédure exécutée.");
    console.log(`[SQL] Identifiant généré : ${utilisateurId}`);

    // ======================================
    // 11. VERIFICATION DU COMPTE CREE
    // ======================================

    const controle = await transaction
      .request()

      .input("utilisateurId", sql.Int, utilisateurId).query(`

                -- Les dates de GestionsBoutiquesV3
                -- sont stockées en DATETIME2(0).

                DECLARE @dtMaintenant DATETIME2(0) =
                    CAST(
                        SYSUTCDATETIME()
                        AS DATETIME2(0)
                    );

                SELECT
                    u.utilisateurId,
                    u.vcNom,
                    u.vcPrenom,
                    u.vcEmail,
                    u.vcTelephone,
                    u.btActif,
                    u.vcMotDePasseHash,

                    (
                        SELECT COUNT(*)

                        FROM dbo.tblUtilisateurRoleGlobal AS urg

                        INNER JOIN dbo.tblRefRole AS r
                            ON r.roleId = urg.roleId

                        WHERE urg.utilisateurId = u.utilisateurId
                          AND urg.btActif = 1
                          AND urg.btPlateforme = 1

                          AND urg.dtAttribution <= @dtMaintenant

                          AND (
                              urg.dtFin IS NULL
                              OR urg.dtFin > @dtMaintenant
                          )

                          AND r.vcCode = 'SUPER_ADMIN'
                          AND r.entrepriseId IS NULL
                          AND r.btPlateforme = 1
                          AND r.btActif = 1

                    ) AS nombreRolesGlobaux,

                    (
                        SELECT COUNT(*)

                        FROM dbo.tblUtilisateurRoleGlobal

                        WHERE utilisateurId = u.utilisateurId
                          AND btActif = 1

                    ) AS nombreAffectationsGlobales,

                    (
                        SELECT COUNT(*)

                        FROM dbo.tblUtilisateurEntreprise

                        WHERE utilisateurId = u.utilisateurId
                          AND btActif = 1

                    ) AS nombreEntreprises,

                    (
                        SELECT COUNT(*)

                        FROM dbo.tblUtilisateurBoutique

                        WHERE utilisateurId = u.utilisateurId
                          AND btActif = 1

                    ) AS nombreBoutiques,

                    @dtMaintenant AS dtVerificationUTC

                FROM dbo.tblUtilisateur AS u

                WHERE u.utilisateurId = @utilisateurId;
            `);

    const utilisateur = controle.recordset?.[0];

    if (!utilisateur) {
      throw new Error("Le compte créé est introuvable.");
    }

    // ======================================
    // 12. DIAGNOSTIC DETAILLE
    // ======================================

    console.log("\n--- Vérification du compte ---");

    console.log(`Utilisateur actif : ${Number(utilisateur.btActif)}`);

    console.log(
      `Rôles SUPER_ADMIN valides : ${utilisateur.nombreRolesGlobaux}`,
    );

    console.log(
      `Affectations globales : ${utilisateur.nombreAffectationsGlobales}`,
    );

    console.log(`Entreprises associées : ${utilisateur.nombreEntreprises}`);

    console.log(`Boutiques associées : ${utilisateur.nombreBoutiques}`);

    console.log("Date de vérification UTC :", utilisateur.dtVerificationUTC);

    // Vérification individuelle de chaque règle.

    if (Number(utilisateur.btActif) !== 1) {
      throw new Error("Le compte utilisateur créé est inactif.");
    }

    if (Number(utilisateur.nombreRolesGlobaux) !== 1) {
      throw new Error(
        "Le rôle SUPER_ADMIN est absent ou non applicable à la date actuelle.",
      );
    }

    if (Number(utilisateur.nombreAffectationsGlobales) !== 1) {
      throw new Error(
        "Le compte possède un nombre incorrect de rôles globaux actifs.",
      );
    }

    if (Number(utilisateur.nombreEntreprises) !== 0) {
      throw new Error(
        "Le SUPER_ADMIN ne doit pas appartenir à une entreprise.",
      );
    }

    if (Number(utilisateur.nombreBoutiques) !== 0) {
      throw new Error(
        "Le SUPER_ADMIN ne doit pas être affecté à une boutique.",
      );
    }

    // ======================================
    // 13. VERIFICATION DU MOT DE PASSE
    // ======================================

    const motDePasseValide = await bcrypt.compare(
      motDePasse,
      utilisateur.vcMotDePasseHash,
    );

    if (!motDePasseValide) {
      throw new Error("La vérification du mot de passe a échoué.");
    }

    console.log("[SECURITE] Mot de passe vérifié.");

    // ======================================
    // 14. VALIDATION DEFINITIVE
    // ======================================

    await transaction.commit();

    transactionActive = false;

    console.log("\n====================================");
    console.log(" SUPER_ADMIN CREE AVEC SUCCES");
    console.log("====================================\n");

    console.log(`ID          : ${utilisateurId}`);
    console.log(`Nom         : ${utilisateur.vcNom}`);
    console.log(`Prénom      : ${utilisateur.vcPrenom}`);
    console.log(`Email       : ${utilisateur.vcEmail || "-"}`);
    console.log(`Téléphone   : ${utilisateur.vcTelephone || "-"}`);
    console.log("Rôle        : SUPER_ADMIN");
    console.log("Statut      : Actif");
    console.log("Entreprise  : Aucune");
    console.log("Boutique    : Aucune");

    console.log("\nLe compte est prêt pour le test de connexion.");
  } catch (error) {
    // ======================================
    // 15. GESTION DES ERREURS
    // ======================================

    if (transaction && transactionActive) {
      try {
        await transaction.rollback();

        transactionActive = false;

        console.log("\n[SQL] Transaction annulée.");
      } catch {
        console.error(
          "[SQL] Annulation non confirmée. Vérifie la base avant toute nouvelle tentative.",
        );
      }
    }

    console.error("\n[ERREUR] Création non confirmée.");

    console.error(error.message);

    if (error.number) {
      console.error(`Code SQL : ${error.number}`);
    }

    process.exitCode = 1;
  } finally {
    // ======================================
    // 16. FERMETURE DE LA CONNEXION
    // ======================================

    if (pool) {
      try {
        await pool.close();

        console.log("\n[SQL] Connexion fermée.");
      } catch {
        console.error("[SQL] Erreur de fermeture de la connexion.");
      }
    }

    process.stdin.pause();
  }
}

// ==========================================
// 17. LANCEMENT DU SCRIPT
// ==========================================

createSuperAdmin();
