
/**
 * @file server.js
 * @description Point d'entrée de l'API de gestion
 * de boutique multi-entreprise.
 *
 * Architecture :
 * - Express 5
 * - Microsoft SQL Server
 * - GestionsBoutiquesV3
 * - Authentification JWT
 * - Nodemailer
 * - Accès SQL par procédures stockées
 *
 * @module Server
 */

"use strict";

require("dotenv").config();

const express = require("express");
const cors = require("cors");

const { poolPromise } = require("./config/db");
const mailer = require("./config/mailer");

const app = express();

let server = null;
let isShuttingDown = false;

/* =====================================================
   1. CONFIGURATION GENERALE
   ===================================================== */

const PORT = Number(process.env.PORT || 3003);

const NODE_ENV = process.env.NODE_ENV || "development";

const IS_PRODUCTION = NODE_ENV === "production";

app.disable("x-powered-by");

/* =====================================================
   2. CONFIGURATION CORS
   ===================================================== */

const allowedOrigins = (
    process.env.CORS_ORIGIN ||
    (
        IS_PRODUCTION
            ? ""
            : "http://localhost:5173,http://localhost:3000"
    )
)
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

const corsOptions = {
    credentials: true,

    methods: [
        "GET",
        "POST",
        "PUT",
        "PATCH",
        "DELETE",
        "OPTIONS"
    ],

    allowedHeaders: [
        "Content-Type",
        "Authorization"
    ],

    origin(origin, callback) {

        // Autorise Postman et les clients serveur.
        if (!origin) {
            return callback(null, true);
        }

        if (allowedOrigins.includes(origin)) {
            return callback(null, true);
        }

        const error = new Error(
            "Origine non autorisée."
        );

        error.status = 403;
        error.code = "CORS_REFUSED";

        return callback(error);
    }
};

/* =====================================================
   3. MIDDLEWARES GLOBAUX
   ===================================================== */

// Diagnostic HTTP uniquement en développement.
// Aucun token, mot de passe ou corps de requête
// n'est journalisé.

if (!IS_PRODUCTION) {

    app.use((req, res, next) => {

        const startTime = Date.now();

        const method = req.method;
        const path = req.path;

        console.log(
            `[HTTP] ${method} ${path}`
        );

        res.once("finish", () => {

            const duration =
                Date.now() - startTime;

            console.log(
                `[HTTP] ${method} ${path} ` +
                `-> ${res.statusCode} (${duration} ms)`
            );
        });

        next();
    });
}

app.use(cors(corsOptions));

app.use(
    express.json({
        limit: "5mb"
    })
);

/* =====================================================
   4. ROUTE PRINCIPALE
   ===================================================== */

app.get("/", (req, res) => {

    return res.json({
        success: true,
        message:
            "API Gestion de Boutique opérationnelle."
    });
});

/* =====================================================
   5. AUTHENTIFICATION ET UTILISATEURS
   ===================================================== */

app.use(
    "/api/auth",
    require("./routes/authRoutes")
);

app.use(
    "/api/users",
    require("./routes/userRoutes")
);

/* =====================================================
   6. ENTREPRISES ET BOUTIQUES
   ===================================================== */

const companyRoutes = require("./routes/companyRoutes");

app.use(
    "/api/companies",
    companyRoutes
);

const storeRoutes =
    require("./routes/storeRoutes");

const boutiquesCompatRoutes =
    require("./routes/boutiquesCompatRoutes");

app.use(
    "/api/stores",
    storeRoutes
);

app.use(
    "/api/boutiques",
    boutiquesCompatRoutes
);

/* =====================================================
   7. DONNEES DE REFERENCE
   ===================================================== */

app.use(
    "/api/refs",
    require("./routes/refRoutes")
);

/* =====================================================
   8. PRODUITS ET ARTICLES
   ===================================================== */

const productRoutes =
    require("./routes/productRoutes");

app.use("/api/products", productRoutes);

app.use("/api/articles", productRoutes);

/* =====================================================
   9. FOURNISSEURS
   ===================================================== */

const supplierRoutes =
    require("./routes/supplierRoutes");

app.use("/api/suppliers", supplierRoutes);

app.use("/api/fournisseurs", supplierRoutes);

/* =====================================================
   10. STOCK ET MOUVEMENTS
   ===================================================== */

const stockRoutes =
    require("./routes/stockRoutes");

app.use("/api/stock", stockRoutes);

app.use("/api/mouvements", stockRoutes);

/* =====================================================
   11. CLIENTS
   ===================================================== */

const customerRoutes =
    require("./routes/customerRoutes");

app.use("/api/customers", customerRoutes);

app.use("/api/clients", customerRoutes);

/* =====================================================
   12. VENTES
   ===================================================== */

const saleRoutes =
    require("./routes/saleRoutes");

app.use("/api/sales", saleRoutes);

app.use("/api/ventes", saleRoutes);

/* =====================================================
   13. APPROVISIONNEMENTS ET ACHATS
   ===================================================== */

app.use(
    "/api/purchases",
    require("./routes/purchaseRoutes")
);

/* =====================================================
   14. CAISSES
   ===================================================== */

app.use(
    "/api/cash",
    require("./routes/cashRoutes")
);

/* =====================================================
   15. DEPENSES
   ===================================================== */

app.use(
    "/api/expenses",
    require("./routes/expenseRoutes")
);

/* =====================================================
   16. TRESORERIE
   ===================================================== */

app.use(
    "/api/treasury",
    require("./routes/treasuryRoutes")
);

/* =====================================================
   17. TABLEAU DE BORD
   ===================================================== */

app.use(
    "/api/dashboard",
    require("./routes/dashboardRoutes")
);

/* =====================================================
   18. AUDIT
   ===================================================== */

app.use(
    "/api/audit",
    require("./routes/auditRoutes")
);

/* =====================================================
   19. COMPTES TIERS ET DETTES
   ===================================================== */

app.use(
    "/api/third-party-accounts",
    require("./routes/thirdPartyAccountRoutes")
);

/* =====================================================
   20. NOTIFICATIONS
   ===================================================== */

app.use(
    "/api/notifications",
    require("./routes/notificationRoutes")
);

/* =====================================================
   21. ROUTES INTROUVABLES
   ===================================================== */

app.use((req, res) => {

    const response = {
        success: false,
        message: "Route introuvable."
    };

    // Informations supplémentaires uniquement
    // en environnement de développement.

    if (!IS_PRODUCTION) {

        console.warn("[ROUTE INTROUVABLE]", {
            method: req.method,
            path: req.path
        });

        response.method = req.method;
        response.path = req.path;
    }

    return res.status(404).json(response);
});

/* =====================================================
   22. GESTION CENTRALISEE DES ERREURS
   ===================================================== */

/**
 * Récupère le numéro d'une erreur SQL Server.
 */
function getSqlErrorNumber(err) {

    const value =
        err?.sqlNumber ??
        err?.number ??
        err?.originalError?.info?.number;

    if (
        value === undefined ||
        value === null ||
        value === ""
    ) {
        return null;
    }

    const number = Number(value);

    return Number.isInteger(number)
        ? number
        : null;
}

// Correspondances métier vérifiées du module utilisateurs.
const USER_SQL_ERRORS = new Map([
    [51150, { status: 403, message: "Vous ne pouvez pas créer un gérant dans cette entreprise." }],
    [51153, { status: 409, message: "Cette adresse email est déjà utilisée." }],
    [51154, { status: 409, message: "Ce numéro de téléphone est déjà utilisé." }],
    [51168, { status: 403, message: "Vous ne disposez pas des autorisations nécessaires pour créer un caissier." }],
    [51170, { status: 403, message: "Vous ne pouvez pas créer un caissier dans une boutique appartenant à une autre entreprise." }],
    [51171, { status: 403, message: "Vous ne pouvez pas créer un caissier dans cette boutique." }],
    [51173, { status: 409, message: "Cette adresse email est déjà utilisée." }],
    [51174, { status: 409, message: "Ce numéro de téléphone est déjà utilisé." }],
]);

// Erreurs métier du parc des entreprises.
const COMPANY_SQL_ERRORS = new Map([
    [51300, { status: 400, message: "Identifiant du demandeur invalide." }],
    [51301, { status: 401, message: "Utilisateur introuvable ou désactivé." }],
    [51302, { status: 403, message: "Accès réservé au SUPER_ADMIN." }],
    [51321, { status: 400, message: "Identifiant entreprise invalide." }],
    [51325, { status: 404, message: "Entreprise introuvable." }],
]);

/* =====================================================
   ERREURS METIER DU MODULE M09
   Produits, catégories et stock initial
   ===================================================== */

const PRODUCT_SQL_ERRORS = new Map([

    [52000, {
        status: 400,
        message: "Identifiant invalide."
    }],

    [52006, {
        status: 403,
        message: "Contexte entreprise non autorisé."
    }],

    [52007, {
        status: 403,
        message: "Cette opération est réservée aux utilisateurs d'une entreprise."
    }],

    [52008, {
        status: 403,
        message: "Vous ne disposez pas des autorisations nécessaires."
    }],

    [52009, {
        status: 409,
        message: "Cette donnée existe déjà."
    }],

    [52019, {
        status: 500,
        message: "Erreur interne de transaction."
    }],

    [52030, {
        status: 400,
        message: "Les informations du stock initial sont invalides."
    }],

    [52031, {
        status: 404,
        message: "Produit introuvable."
    }],

    [52032, {
        status: 409,
        message: "Le stock ne peut pas être initialisé dans son état actuel."
    }],

    [52033, {
        status: 409,
        message: "Ce produit possède déjà un historique de stock."
    }],

    [52034, {
        status: 500,
        message: "Une référence interne est manquante."
    }],

    [52035, {
        status: 500,
        message: "Une incohérence interne du stock a été détectée."
    }]

]);

/**
 * Détermine le statut HTTP d'une erreur.
 */
function getErrorStatus(err) {

    const explicitStatus = Number(
        err?.statusCode ?? err?.status
    );

    if (
        Number.isInteger(explicitStatus) &&
        explicitStatus >= 400 &&
        explicitStatus <= 599
    ) {
        return explicitStatus;
    }

    const sqlNumber =
        getSqlErrorNumber(err);

    const mappedError = USER_SQL_ERRORS.get(sqlNumber) ?? COMPANY_SQL_ERRORS.get(sqlNumber);
    if (mappedError) {
        return mappedError.status;
    }

    /* ---------------------------------------------
       Erreurs de contraintes SQL
       --------------------------------------------- */

    switch (sqlNumber) {

        // Violation d'une clé unique.
        case 2601:
        case 2627:
            return 409;

        // Violation d'une contrainte.
        case 547:
            return 409;

        // Donnée trop longue.
        case 8152:
        case 2628:
            return 400;

        // Interblocage ou délai de verrouillage.
        case 1205:
        case 1222:
            return 503;

        // Délai d'exécution dépassé.
        case -2:
            return 503;

        default:
            break;
    }

    /* ---------------------------------------------
       Erreurs métier des procédures V3
       --------------------------------------------- */

    if (
        sqlNumber !== null &&
        sqlNumber >= 51000 &&
        sqlNumber <= 51202
    ) {
        return 400;
    }

    /* ---------------------------------------------
       Erreurs de connexion SQL Server
       --------------------------------------------- */

    if (
        [
            "ETIMEOUT",
            "ESOCKET",
            "ECONNCLOSED",
            "ENOTOPEN",
            "ECONNREFUSED",
            "ECONNRESET",
            "ELOGIN",
            "ENOCONN"
        ].includes(err?.code)
    ) {
        return 503;
    }

    /* ---------------------------------------------
       Erreurs JWT
       --------------------------------------------- */

    if (
        [
            "JsonWebTokenError",
            "TokenExpiredError",
            "NotBeforeError"
        ].includes(err?.name)
    ) {
        return 401;
    }

    /* ---------------------------------------------
       Requête JSON invalide
       --------------------------------------------- */

    if (err?.type === "entity.parse.failed") {
        return 400;
    }

    if (err?.type === "entity.too.large") {
        return 413;
    }

    return 500;
}

/**
 * Construit un message public destiné au frontend.
 *
 * Les erreurs techniques internes ne sont jamais
 * transmises directement au client.
 */
function getPublicErrorMessage(err, status) {

    const sqlNumber =
        getSqlErrorNumber(err);

    if (status >= 500) {

        if (status === 503) {
            return (
                "Service temporairement indisponible. " +
                "Veuillez réessayer."
            );
        }

        return "Erreur interne du serveur.";
    }

    if (err?.code === "CORS_REFUSED") {
        return "Origine non autorisée.";
    }

    if (err?.type === "entity.parse.failed") {
        return "Le contenu JSON de la requête est invalide.";
    }

    if (status === 413) {
        return "La taille de la requête dépasse la limite autorisée.";
    }

    const mappedError = USER_SQL_ERRORS.get(sqlNumber) ?? COMPANY_SQL_ERRORS.get(sqlNumber);
    if (mappedError && mappedError.status === status) {
        return mappedError.message;
    }

    switch (sqlNumber) {

        case 2601:
        case 2627:
            return "Cette donnée existe déjà.";

        case 547:
            return (
                "Cette opération est incompatible " +
                "avec les données existantes."
            );

        case 8152:
        case 2628:
            return "Une valeur dépasse la longueur autorisée.";

        default:
            break;
    }

    switch (status) {

        case 400:
            return "La demande ne respecte pas les règles de validation.";

        case 401:
            return "Authentification invalide ou expirée.";

        case 403:
            return "Vous ne disposez pas des autorisations nécessaires.";

        case 404:
            return "Ressource introuvable.";

        case 409:
            return "Cette opération entre en conflit avec les données existantes.";

        case 422:
            return "Les données transmises sont invalides.";

        case 429:
            return "Trop de requêtes. Veuillez patienter.";

        default:
            return "La requête n’a pas pu être traitée.";
    }
}

/**
 * Middleware central de gestion des erreurs.
 */
app.use((err, req, res, next) => {

    if (res.headersSent) {
        return next(err);
    }

    const status =
        getErrorStatus(err);

    const sqlNumber =
        getSqlErrorNumber(err);

    const message =
        getPublicErrorMessage(err, status);

    // Métadonnées techniques.
    // Ne jamais journaliser les objets req ou err
    // dans leur intégralité.

    const errorLog = {
        method: req.method,
        path: req.path,
        status,
        name: err?.name || "Error",
        code: err?.code || null,
        sqlNumber
    };

    // Diagnostic local des erreurs du module boutiques.
    // Les messages contrôlés du DAL et du contrôleur
    // permettent de retrouver la validation en cause.

    if (
        !IS_PRODUCTION &&
        typeof err?.message === "string" &&
        (
            (
                sqlNumber !== null &&
                sqlNumber >= 51500 &&
                sqlNumber <= 51573
            ) ||
            (
                sqlNumber === null &&
                status === 400 &&
                /^\/api\/(?:stores|boutiques)(?:\/|$)/.test(
                    req.path
                ) &&
                /^(userId|requestedByUserId|demandeurId|companyId|entrepriseId|storeId|storeTypeCode|vcStoreCode|vcStoreName|vcAddress|btEnabled)\b/.test(
                    err.message
                )
            )
        )
    ) {
        errorLog.detail = err.message
            .replace(/[\r\n]/g, " ")
            .slice(0, 300);
    }

    if (status >= 500) {

        console.error(
            "[ERREUR SERVEUR]",
            errorLog
        );

    } else {

        console.warn(
            "[REQUETE REFUSEE]",
            errorLog
        );
    }

    const response = {
        success: false,
        message
    };

    // Numéro SQL disponible uniquement
    // en environnement de développement.

    if (
        !IS_PRODUCTION &&
        sqlNumber !== null
    ) {
        response.sqlNumber = sqlNumber;
    }

    return res.status(status).json(response);
});

/* =====================================================
   23. VERIFICATION DE LA CONFIGURATION
   ===================================================== */

function validateConfiguration() {

    if (
        !Number.isInteger(PORT) ||
        PORT <= 0 ||
        PORT > 65535
    ) {
        throw new Error(
            "Le port du serveur est invalide."
        );
    }

    if (
        !process.env.JWT_SECRET ||
        !process.env.JWT_SECRET.trim()
    ) {
        throw new Error(
            "JWT_SECRET doit être configuré."
        );
    }

    if (
        !process.env.JWT_RESET_SECRET ||
        Buffer.byteLength(
            process.env.JWT_RESET_SECRET,
            "utf8"
        ) < 32
    ) {
        throw new Error(
            "JWT_RESET_SECRET doit contenir au moins 32 octets."
        );
    }

    if (
        process.env.JWT_SECRET ===
        process.env.JWT_RESET_SECRET
    ) {
        throw new Error(
            "Les secrets JWT de connexion et de récupération doivent être différents."
        );
    }

    if (IS_PRODUCTION) {

        if (
            Buffer.byteLength(
                process.env.JWT_SECRET,
                "utf8"
            ) < 32
        ) {
            throw new Error(
                "JWT_SECRET est trop court pour la production."
            );
        }

        if (allowedOrigins.length === 0) {
            throw new Error(
                "CORS_ORIGIN doit être configuré en production."
            );
        }

        for (const origin of allowedOrigins) {

            let parsedOrigin;

            try {
                parsedOrigin = new URL(origin);
            } catch {
                throw new Error(
                    "Une origine CORS est invalide."
                );
            }

            if (
                parsedOrigin.protocol !== "https:" ||
                parsedOrigin.origin !== origin
            ) {
                throw new Error(
                    "Les origines CORS doivent être des origines HTTPS valides."
                );
            }
        }
    }
}

/* =====================================================
   24. VERIFICATION DE NODEMAILER
   ===================================================== */

async function verifyMailer() {

    try {

        await mailer.verifyConnection();

        console.log(
            "[EMAIL] Connexion SMTP réussie."
        );

    } catch (err) {

        // Une panne de messagerie ne doit pas
        // empêcher le fonctionnement de l'API.

        console.warn(
            "[EMAIL] Service de messagerie indisponible.",
            {
                code: err?.code || null,
                name: err?.name || "Error"
            }
        );
    }
}

/* =====================================================
   25. DIAGNOSTIC DES ROUTES ENTREPRISES ET BOUTIQUES
   ===================================================== */

/**
 * Affiche les routes effectivement chargées
 * par Express pour les modules entreprises et boutiques.
 *
 * Diagnostic uniquement en développement.
 */
function logCompanyAndStoreRoutes() {

    if (IS_PRODUCTION) {
        return;
    }

    console.log(
        "[ROUTES] Modules entreprises et boutiques :"
    );

    const routers = [
        {
            prefix: "/api/companies",
            router: companyRoutes
        },
        {
            prefix: "/api/stores",
            router: storeRoutes
        },
        {
            prefix: "/api/boutiques",
            router: boutiquesCompatRoutes
        }
    ];

    for (const entry of routers) {

        if (!Array.isArray(entry.router.stack)) {
            continue;
        }

        for (const layer of entry.router.stack) {

            if (!layer.route) {
                continue;
            }

            const methods = Object.entries(
                layer.route.methods || {}
            )
                .filter(([, enabled]) => enabled)
                .map(([method]) => method.toUpperCase());

            const routePath = layer.route.path;

            if (typeof routePath !== "string") {
                continue;
            }

            const fullPath =
                entry.prefix +
                (routePath === "/" ? "" : routePath);

            for (const method of methods) {

                console.log(
                    `[ROUTE] ${method} ${fullPath}`
                );
            }
        }
    }
}

/* =====================================================
   26. DEMARRAGE DU SERVEUR
   ===================================================== */

async function startServer() {

    try {

        validateConfiguration();

        console.log(
            "[API] Vérification de la configuration réussie."
        );

        /* -----------------------------------------
           Connexion SQL Server obligatoire
           ----------------------------------------- */

        const pool = await poolPromise;

        if (!pool || !pool.connected) {

            throw new Error(
                "La connexion SQL Server est indisponible."
            );
        }

        // Interdit le démarrage sur une ancienne base.

        if (
            pool.config?.database !==
            "GestionsBoutiquesV3"
        ) {
            throw new Error(
                "La connexion doit cibler GestionsBoutiquesV3."
            );
        }

        console.log(
            "[SQL] Connexion à GestionsBoutiquesV3 réussie."
        );

        /* -----------------------------------------
           Démarrage HTTP
           ----------------------------------------- */

        await new Promise((resolve, reject) => {

            server = app.listen(PORT);

            server.once("error", reject);

            server.once("listening", () => {

                server.removeListener(
                    "error",
                    reject
                );

                resolve();
            });
        });

        server.on("error", (err) => {

            console.error(
                "[API] Erreur du serveur HTTP.",
                {
                    code: err?.code || null
                }
            );

            shutdown("HTTP_ERROR", 1);
        });

        console.log(
            `[API] Serveur démarré sur le port ${PORT}.`
        );

        console.log(
            `[API] Environnement : ${NODE_ENV}.`
        );

        // Diagnostic des routes réellement chargées.

        logCompanyAndStoreRoutes();

        /* -----------------------------------------
           Vérification SMTP non bloquante
           ----------------------------------------- */

        void verifyMailer();

        return server;

    } catch (err) {

        console.error(
            "[DEMARRAGE] Impossible de démarrer le serveur.",
            {
                name: err?.name || "Error",
                code: err?.code || null,
                sqlNumber: getSqlErrorNumber(err)
            }
        );

        await shutdown("STARTUP_ERROR", 1);

        return null;
    }
}

/* =====================================================
   27. ARRET PROPRE DU SERVEUR
   ===================================================== */

async function shutdown(signal, exitCode = 0) {

    if (isShuttingDown) {
        return;
    }

    isShuttingDown = true;

    console.log(
        `[API] Arrêt du serveur : ${signal}.`
    );

    // Empêche un arrêt bloqué indéfiniment.

    const forceExitTimer = setTimeout(() => {

        console.error(
            "[API] Délai maximal d’arrêt dépassé."
        );

        process.exit(1);

    }, 15000);

    forceExitTimer.unref();

    try {

        /* -----------------------------------------
           Arrêt des nouvelles requêtes HTTP
           ----------------------------------------- */

        if (server && server.listening) {

            await new Promise((resolve, reject) => {

                server.close((err) => {

                    if (err) {
                        return reject(err);
                    }

                    resolve();
                });
            });
        }

    } catch {

        exitCode = 1;

        console.error(
            "[API] Erreur pendant la fermeture HTTP."
        );
    }

    try {

        /* -----------------------------------------
           Fermeture de Nodemailer
           ----------------------------------------- */

        await mailer.closeConnection();

        console.log(
            "[EMAIL] Connexion SMTP fermée."
        );

    } catch {

        exitCode = 1;

        console.warn(
            "[EMAIL] Erreur pendant la fermeture SMTP."
        );
    }

    try {

        /* -----------------------------------------
           Fermeture de SQL Server
           ----------------------------------------- */

        const pool = await poolPromise;

        if (pool && pool.connected) {

            await pool.close();

            console.log(
                "[SQL] Connexion SQL Server fermée."
            );
        }

    } catch {

        exitCode = 1;

        console.warn(
            "[SQL] Erreur pendant la fermeture SQL Server."
        );
    }

    clearTimeout(forceExitTimer);

    process.exitCode = exitCode;
}

/* =====================================================
   28. EXECUTION DU SERVEUR
   ===================================================== */

if (require.main === module) {

    process.once("SIGINT", () => {

        shutdown("SIGINT");
    });

    process.once("SIGTERM", () => {

        shutdown("SIGTERM");
    });

    startServer();
}

/* =====================================================
   29. EXPORTATION
   ===================================================== */

module.exports = app;
