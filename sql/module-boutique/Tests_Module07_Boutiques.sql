
USE [GestionsBoutiquesV3];
GO

SET NOCOUNT ON;

/* ============================================================
   TESTS GROUPES - MODULE 07
   Gestion des boutiques

   ADMIN       : 4
   SUPER_ADMIN : 3
   ENTREPRISE  : 1

   Les donnees de test sont annulees.
   ============================================================ */

IF @@TRANCOUNT <> 0
    THROW 51990, 'Une transaction est deja ouverte.', 1;

IF EXISTS
(
    SELECT 1
    FROM dbo.tblBoutique
    WHERE entrepriseId = 1
)
    THROW 51991, 'Ce script exige une entreprise sans boutique.', 1;


DECLARE @AdminId INT = 4;
DECLARE @SuperAdminId INT = 3;
DECLARE @EntrepriseId INT = 1;

DECLARE @PrincipaleId INT;
DECLARE @SecondaireId INT;

DECLARE @Resultats TABLE
(
    Numero INT IDENTITY(1,1),
    Test NVARCHAR(200),
    Statut VARCHAR(15),
    ErreurAttendue INT NULL,
    ErreurObtenue INT NULL,
    Message NVARCHAR(4000)
);


/* ============================================================
   GROUPE A : TESTS POSITIFS
   ============================================================ */

BEGIN TRY

    BEGIN TRANSACTION;

    /* TEST 01 : Creation principale */

    EXEC dbo.uspCreerBoutique
        @demandeurId = @AdminId,
        @entrepriseId = @EntrepriseId,
        @vcCodeBoutique = 'TEST-P01',
        @vcNomBoutique = 'Boutique principale test',
        @vcAdresse = 'Conakry',
        @vcCodeTypeBoutique = 'MAGASIN_PRINCIPAL';

    SELECT @PrincipaleId = boutiqueId
    FROM dbo.tblBoutique
    WHERE entrepriseId = @EntrepriseId
      AND vcCodeBoutique = 'TEST-P01'
      AND btActif = 1;

    IF @PrincipaleId IS NULL
        THROW 51901, 'Creation principale non confirmee.', 1;

    INSERT INTO @Resultats
    VALUES
    (
        N'01 - Creation boutique principale',
        'REUSSI', NULL, NULL, N'Boutique creee'
    );


    /* TEST 02 : Creation secondaire */

    EXEC dbo.uspCreerBoutique
        @demandeurId = @AdminId,
        @entrepriseId = @EntrepriseId,
        @vcCodeBoutique = 'TEST-S01',
        @vcNomBoutique = 'Boutique secondaire test',
        @vcCodeTypeBoutique = 'SECONDAIRE';

    SELECT @SecondaireId = boutiqueId
    FROM dbo.tblBoutique
    WHERE entrepriseId = @EntrepriseId
      AND vcCodeBoutique = 'TEST-S01'
      AND btActif = 1;

    IF @SecondaireId IS NULL
        THROW 51902, 'Creation secondaire non confirmee.', 1;

    INSERT INTO @Resultats
    VALUES
    (
        N'02 - Creation boutique secondaire',
        'REUSSI', NULL, NULL, N'Boutique creee'
    );


    /* TEST 03 : Plusieurs boutiques secondaires */

    EXEC dbo.uspCreerBoutique
        @demandeurId = @AdminId,
        @entrepriseId = @EntrepriseId,
        @vcCodeBoutique = 'TEST-S02',
        @vcNomBoutique = 'Deuxieme secondaire',
        @vcCodeTypeBoutique = 'SECONDAIRE';

    IF
    (
        SELECT COUNT(*)
        FROM dbo.tblBoutique
        WHERE entrepriseId = @EntrepriseId
          AND btActif = 1
    ) <> 3
        THROW 51903, 'Nombre de boutiques incorrect.', 1;

    INSERT INTO @Resultats
    VALUES
    (
        N'03 - Creation de plusieurs secondaires',
        'REUSSI', NULL, NULL, N'Trois boutiques actives'
    );


    /* TEST 04 : Liste complete */

    PRINT 'TEST 04 : Trois boutiques attendues';

    EXEC dbo.uspListerBoutiquesEntreprise
        @demandeurId = @AdminId,
        @entrepriseId = @EntrepriseId,
        @btActif = NULL;

    INSERT INTO @Resultats
    VALUES
    (
        N'04 - Liste complete',
        'A VERIFIER', NULL, NULL,
        N'Verifier les trois lignes retournees'
    );


    /* TEST 05 : Liste active */

    PRINT 'TEST 05 : Trois boutiques actives attendues';

    EXEC dbo.uspListerBoutiquesEntreprise
        @demandeurId = @AdminId,
        @entrepriseId = @EntrepriseId,
        @btActif = 1;

    INSERT INTO @Resultats
    VALUES
    (
        N'05 - Liste active',
        'A VERIFIER', NULL, NULL,
        N'Verifier les trois lignes retournees'
    );


    /* TEST 06 : Consultation par ID */

    PRINT 'TEST 06 : Boutique principale attendue';

    EXEC dbo.uspObtenirBoutiqueParId
        @demandeurId = @AdminId,
        @entrepriseId = @EntrepriseId,
        @boutiqueId = @PrincipaleId;

    INSERT INTO @Resultats
    VALUES
    (
        N'06 - Consultation par identifiant',
        'A VERIFIER', NULL, NULL,
        N'Verifier la boutique retournee'
    );


    /* TEST 07 : Modification du nom */

    EXEC dbo.uspModifierBoutique
        @demandeurId = @AdminId,
        @entrepriseId = @EntrepriseId,
        @boutiqueId = @PrincipaleId,
        @vcNomBoutique = 'Principale modifiee';

    IF NOT EXISTS
    (
        SELECT 1
        FROM dbo.tblBoutique
        WHERE boutiqueId = @PrincipaleId
          AND vcNomBoutique = 'Principale modifiee'
          AND vcAdresse = 'Conakry'
    )
        THROW 51907, 'Modification du nom incorrecte.', 1;

    INSERT INTO @Resultats
    VALUES
    (
        N'07 - Modification du nom',
        'REUSSI', NULL, NULL,
        N'Nom modifie et adresse conservee'
    );


    /* TEST 08 : Modification adresse */

    EXEC dbo.uspModifierBoutique
        @demandeurId = @AdminId,
        @entrepriseId = @EntrepriseId,
        @boutiqueId = @PrincipaleId,
        @vcAdresse = 'Kagbelen';

    IF NOT EXISTS
    (
        SELECT 1
        FROM dbo.tblBoutique
        WHERE boutiqueId = @PrincipaleId
          AND vcAdresse = 'Kagbelen'
          AND vcNomBoutique = 'Principale modifiee'
    )
        THROW 51908, 'Modification adresse incorrecte.', 1;

    INSERT INTO @Resultats
    VALUES
    (
        N'08 - Modification adresse',
        'REUSSI', NULL, NULL,
        N'Adresse modifiee et nom conserve'
    );


    /* TEST 09 : Effacement adresse facultative */

    EXEC dbo.uspModifierBoutique
        @demandeurId = @AdminId,
        @entrepriseId = @EntrepriseId,
        @boutiqueId = @PrincipaleId,
        @vcAdresse = '';

    IF NOT EXISTS
    (
        SELECT 1
        FROM dbo.tblBoutique
        WHERE boutiqueId = @PrincipaleId
          AND vcAdresse IS NULL
    )
        THROW 51909, 'Adresse non effacee.', 1;

    INSERT INTO @Resultats
    VALUES
    (
        N'09 - Effacement adresse',
        'REUSSI', NULL, NULL,
        N'Adresse devenue NULL'
    );


    /* TEST 10 : Desactivation */

    EXEC dbo.uspModifierStatutBoutique
        @demandeurId = @AdminId,
        @entrepriseId = @EntrepriseId,
        @boutiqueId = @SecondaireId,
        @btActif = 0;

    IF NOT EXISTS
    (
        SELECT 1
        FROM dbo.tblBoutique
        WHERE boutiqueId = @SecondaireId
          AND btActif = 0
    )
        THROW 51910, 'Desactivation incorrecte.', 1;

    INSERT INTO @Resultats
    VALUES
    (
        N'10 - Desactivation boutique',
        'REUSSI', NULL, NULL,
        N'Boutique conservee avec btActif = 0'
    );


    /* TEST 11 : Conservation des donnees */

    IF NOT EXISTS
    (
        SELECT 1
        FROM dbo.tblBoutique
        WHERE boutiqueId = @SecondaireId
          AND entrepriseId = @EntrepriseId
          AND vcCodeBoutique = 'TEST-S01'
          AND vcNomBoutique = 'Boutique secondaire test'
          AND userId = @AdminId
          AND btActif = 0
    )
        THROW 51911, 'Donnees boutique non conservees.', 1;

    INSERT INTO @Resultats
    VALUES
    (
        N'11 - Conservation des informations',
        'REUSSI', NULL, NULL,
        N'Informations boutique conservees'
    );


    /* TEST 12 : Liste desactivee */

    PRINT 'TEST 12 : Une boutique desactivee attendue';

    EXEC dbo.uspListerBoutiquesEntreprise
        @demandeurId = @AdminId,
        @entrepriseId = @EntrepriseId,
        @btActif = 0;

    INSERT INTO @Resultats
    VALUES
    (
        N'12 - Liste des boutiques desactivees',
        'A VERIFIER', NULL, NULL,
        N'Verifier la boutique TEST-S01'
    );


    /* TEST 13 : Liste active apres desactivation */

    PRINT 'TEST 13 : Deux boutiques actives attendues';

    EXEC dbo.uspListerBoutiquesEntreprise
        @demandeurId = @AdminId,
        @entrepriseId = @EntrepriseId,
        @btActif = 1;

    INSERT INTO @Resultats
    VALUES
    (
        N'13 - Filtre actif apres desactivation',
        'A VERIFIER', NULL, NULL,
        N'Verifier les deux lignes actives'
    );


    /* TEST 14 : Consultation boutique desactivee */

    PRINT 'TEST 14 : TEST-S01 avec btActif = 0';

    EXEC dbo.uspObtenirBoutiqueParId
        @demandeurId = @AdminId,
        @entrepriseId = @EntrepriseId,
        @boutiqueId = @SecondaireId;

    INSERT INTO @Resultats
    VALUES
    (
        N'14 - Consultation boutique desactivee',
        'A VERIFIER', NULL, NULL,
        N'Verifier le statut desactive'
    );


    /* TEST 15 : Desactivation repetee */

    EXEC dbo.uspModifierStatutBoutique
        @demandeurId = @AdminId,
        @entrepriseId = @EntrepriseId,
        @boutiqueId = @SecondaireId,
        @btActif = 0;

    INSERT INTO @Resultats
    VALUES
    (
        N'15 - Desactivation repetee',
        'A VERIFIER', NULL, NULL,
        N'btModification doit etre egal a 0'
    );


    /* TEST 16 : Reactivation */

    EXEC dbo.uspModifierStatutBoutique
        @demandeurId = @AdminId,
        @entrepriseId = @EntrepriseId,
        @boutiqueId = @SecondaireId,
        @btActif = 1;

    IF NOT EXISTS
    (
        SELECT 1
        FROM dbo.tblBoutique
        WHERE boutiqueId = @SecondaireId
          AND btActif = 1
    )
        THROW 51916, 'Reactivation incorrecte.', 1;

    INSERT INTO @Resultats
    VALUES
    (
        N'16 - Reactivation boutique',
        'REUSSI', NULL, NULL,
        N'Boutique reactivee'
    );


    /* TEST 17 : Reactivation repetee */

    EXEC dbo.uspModifierStatutBoutique
        @demandeurId = @AdminId,
        @entrepriseId = @EntrepriseId,
        @boutiqueId = @SecondaireId,
        @btActif = 1;

    INSERT INTO @Resultats
    VALUES
    (
        N'17 - Reactivation repetee',
        'A VERIFIER', NULL, NULL,
        N'btModification doit etre egal a 0'
    );


    /* Annulation des donnees de test */

    ROLLBACK TRANSACTION;

END TRY

BEGIN CATCH

    IF XACT_STATE() <> 0
        ROLLBACK TRANSACTION;

    INSERT INTO @Resultats
    VALUES
    (
        N'Interruption du groupe positif',
        'ECHEC',
        NULL,
        ERROR_NUMBER(),
        ERROR_MESSAGE()
    );

END CATCH;


/* ============================================================
   GROUPE B : TESTS NEGATIFS

   Chaque test est execute independamment.
   ============================================================ */

DECLARE @TestsNegatifs TABLE
(
    TestId INT PRIMARY KEY,
    NomTest NVARCHAR(200),
    ErreurAttendue INT,
    Commande NVARCHAR(MAX)
);

INSERT INTO @TestsNegatifs
VALUES

(
    18,
    N'18 - Premiere boutique secondaire interdite',
    51513,
    N'EXEC dbo.uspCreerBoutique
        4, 1, ''TEST-NEG'', ''Secondaire'', NULL,
        ''SECONDAIRE'';'
),

(
    19,
    N'19 - Demandeur invalide',
    51500,
    N'EXEC dbo.uspCreerBoutique
        0, 1, ''TEST-NEG'', ''Test'';'
),

(
    20,
    N'20 - Entreprise invalide',
    51501,
    N'EXEC dbo.uspCreerBoutique
        4, 0, ''TEST-NEG'', ''Test'';'
),

(
    21,
    N'21 - Code boutique vide',
    51502,
    N'EXEC dbo.uspCreerBoutique
        4, 1, '''', ''Test'';'
),

(
    22,
    N'22 - Nom boutique vide',
    51503,
    N'EXEC dbo.uspCreerBoutique
        4, 1, ''TEST-NEG'', '''';'
),

(
    23,
    N'23 - Type boutique invalide',
    51504,
    N'EXEC dbo.uspCreerBoutique
        4, 1, ''TEST-NEG'', ''Test'', NULL,
        ''INCONNU'';'
),

(
    24,
    N'24 - Utilisateur inexistant',
    51505,
    N'EXEC dbo.uspCreerBoutique
        2147483647, 1, ''TEST-NEG'', ''Test'';'
),

(
    25,
    N'25 - Creation interdite au SUPER_ADMIN',
    51506,
    N'EXEC dbo.uspCreerBoutique
        3, 1, ''TEST-NEG'', ''Test'';'
),

(
    26,
    N'26 - Creation hors entreprise autorisee',
    51508,
    N'EXEC dbo.uspCreerBoutique
        4, 2147483647, ''TEST-NEG'', ''Test'';'
),

(
    27,
    N'27 - Liste interdite au SUPER_ADMIN',
    51523,
    N'EXEC dbo.uspListerBoutiquesEntreprise
        3, 1, NULL;'
),

(
    28,
    N'28 - Liste hors entreprise autorisee',
    51525,
    N'EXEC dbo.uspListerBoutiquesEntreprise
        4, 2147483647, NULL;'
),

(
    29,
    N'29 - Consultation boutique inexistante',
    51538,
    N'EXEC dbo.uspObtenirBoutiqueParId
        4, 1, 2147483647;'
),

(
    30,
    N'30 - Consultation interdite au SUPER_ADMIN',
    51534,
    N'EXEC dbo.uspObtenirBoutiqueParId
        3, 1, 2147483647;'
),

(
    31,
    N'31 - Modification avec nom vide',
    51543,
    N'EXEC dbo.uspModifierBoutique
        4, 1, 1, '''', NULL;'
),

(
    32,
    N'32 - Modification sans parametre',
    51544,
    N'EXEC dbo.uspModifierBoutique
        4, 1, 1, NULL, NULL;'
),

(
    33,
    N'33 - Modification boutique inexistante',
    51551,
    N'EXEC dbo.uspModifierBoutique
        4, 1, 2147483647, ''Test'', NULL;'
),

(
    34,
    N'34 - Modification interdite au SUPER_ADMIN',
    51546,
    N'EXEC dbo.uspModifierBoutique
        3, 1, 1, ''Test'', NULL;'
),

(
    35,
    N'35 - Statut NULL interdit',
    51563,
    N'EXEC dbo.uspModifierStatutBoutique
        4, 1, 1, NULL;'
),

(
    36,
    N'36 - Desactivation boutique inexistante',
    51570,
    N'EXEC dbo.uspModifierStatutBoutique
        4, 1, 2147483647, 0;'
),

(
    37,
    N'37 - Desactivation interdite au SUPER_ADMIN',
    51565,
    N'EXEC dbo.uspModifierStatutBoutique
        3, 1, 1, 0;'
),

(
    38,
    N'38 - Deuxieme boutique principale interdite',
    51514,
    N'
    EXEC dbo.uspCreerBoutique
        4, 1, ''TEST-P01'', ''Principale 1'';

    EXEC dbo.uspCreerBoutique
        4, 1, ''TEST-P02'', ''Principale 2'';
    '
),

(
    39,
    N'39 - Code boutique en doublon',
    51512,
    N'
    EXEC dbo.uspCreerBoutique
        4, 1, ''TEST-P01'', ''Principale 1'';

    EXEC dbo.uspCreerBoutique
        4, 1, ''TEST-P01'', ''Doublon'',
        NULL, ''SECONDAIRE'';
    '
),

(
    40,
    N'40 - Reactivation principale en conflit',
    51573,
    N'
    DECLARE @Id INT;

    EXEC dbo.uspCreerBoutique
        4, 1, ''TEST-P01'', ''Principale 1'';

    SELECT @Id = boutiqueId
    FROM dbo.tblBoutique
    WHERE entrepriseId = 1
      AND vcCodeBoutique = ''TEST-P01'';

    EXEC dbo.uspModifierStatutBoutique
        4, 1, @Id, 0;

    EXEC dbo.uspCreerBoutique
        4, 1, ''TEST-P02'', ''Principale 2'';

    EXEC dbo.uspModifierStatutBoutique
        4, 1, @Id, 1;
    '
),

(
    41,
    N'41 - Code desactive toujours reserve',
    51512,
    N'
    DECLARE @Id INT;

    EXEC dbo.uspCreerBoutique
        4, 1, ''TEST-P01'', ''Principale 1'';

    SELECT @Id = boutiqueId
    FROM dbo.tblBoutique
    WHERE entrepriseId = 1
      AND vcCodeBoutique = ''TEST-P01'';

    EXEC dbo.uspModifierStatutBoutique
        4, 1, @Id, 0;

    EXEC dbo.uspCreerBoutique
        4, 1, ''TEST-P01'', ''Autre boutique'';
    '
),

(
    42,
    N'42 - Desactivation avec session ouverte',
    51571,
    N'
    DECLARE @Id INT;
    DECLARE @CaisseId INT;

    EXEC dbo.uspCreerBoutique
        4, 1, ''TEST-P01'', ''Principale test'';

    SELECT @Id = boutiqueId
    FROM dbo.tblBoutique
    WHERE entrepriseId = 1
      AND vcCodeBoutique = ''TEST-P01'';

    INSERT INTO dbo.tblCaisse
    (
        boutiqueId,
        vcNomCaisse,
        btActif
    )
    VALUES
    (
        @Id,
        ''CAISSE-TEST'',
        1
    );

    SET @CaisseId = CONVERT(INT, SCOPE_IDENTITY());

    INSERT INTO dbo.tblSessionCaisse
    (
        caisseId,
        utilisateurId,
        dcMontantOuverture
    )
    VALUES
    (
        @CaisseId,
        4,
        0
    );

    EXEC dbo.uspModifierStatutBoutique
        4, 1, @Id, 0;
    '
);


/* ============================================================
   EXECUTION AUTOMATIQUE DES TESTS NEGATIFS
   ============================================================ */

DECLARE @TestId INT;
DECLARE @NomTest NVARCHAR(200);
DECLARE @ErreurAttendue INT;
DECLARE @Commande NVARCHAR(MAX);
DECLARE @ErreurObtenue INT;
DECLARE @MessageErreur NVARCHAR(4000);

DECLARE CurseurTests CURSOR LOCAL FAST_FORWARD
FOR

SELECT
    TestId,
    NomTest,
    ErreurAttendue,
    Commande
FROM @TestsNegatifs
ORDER BY TestId;

OPEN CurseurTests;

FETCH NEXT FROM CurseurTests
INTO
    @TestId,
    @NomTest,
    @ErreurAttendue,
    @Commande;

WHILE @@FETCH_STATUS = 0
BEGIN

    SET @ErreurObtenue = NULL;
    SET @MessageErreur = NULL;

    BEGIN TRY

        BEGIN TRANSACTION;

        EXEC sys.sp_executesql @Commande;

        IF XACT_STATE() <> 0
            ROLLBACK TRANSACTION;

        INSERT INTO @Resultats
        VALUES
        (
            @NomTest,
            'ECHEC',
            @ErreurAttendue,
            NULL,
            N'Operation acceptee alors que le refus etait attendu.'
        );

    END TRY

    BEGIN CATCH

        SET @ErreurObtenue = ERROR_NUMBER();
        SET @MessageErreur = ERROR_MESSAGE();

        IF XACT_STATE() <> 0
            ROLLBACK TRANSACTION;

        INSERT INTO @Resultats
        VALUES
        (
            @NomTest,

            CASE
                WHEN @ErreurObtenue = @ErreurAttendue
                THEN 'REUSSI'
                ELSE 'ECHEC'
            END,

            @ErreurAttendue,
            @ErreurObtenue,
            @MessageErreur
        );

    END CATCH;

    FETCH NEXT FROM CurseurTests
    INTO
        @TestId,
        @NomTest,
        @ErreurAttendue,
        @Commande;

END;

CLOSE CurseurTests;
DEALLOCATE CurseurTests;


/* ============================================================
   BILAN DETAILLE
   ============================================================ */

SELECT
    Numero,
    Test,
    Statut,
    ErreurAttendue,
    ErreurObtenue,
    Message
FROM @Resultats
ORDER BY Numero;


/* ============================================================
   BILAN GLOBAL
   ============================================================ */

SELECT

    COUNT(*) AS TotalTests,

    SUM
    (
        CASE WHEN Statut = 'REUSSI'
        THEN 1 ELSE 0 END
    ) AS TestsReussis,

    SUM
    (
        CASE WHEN Statut = 'ECHEC'
        THEN 1 ELSE 0 END
    ) AS TestsEchoues,

    SUM
    (
        CASE WHEN Statut = 'A VERIFIER'
        THEN 1 ELSE 0 END
    ) AS TestsAVerifier,

    CAST
    (
        100.0 *
        SUM
        (
            CASE WHEN Statut = 'REUSSI'
            THEN 1 ELSE 0 END
        )
        / NULLIF(COUNT(*), 0)

        AS DECIMAL(5,2)
    ) AS PourcentageReussiteAutomatique

FROM @Resultats;


/* ============================================================
   AFFICHAGE DES ECHECS UNIQUEMENT
   ============================================================ */

SELECT *
FROM @Resultats
WHERE Statut = 'ECHEC';


/* ============================================================
   VERIFICATION DU NETTOYAGE
   ============================================================ */

SELECT
    COUNT(*) AS BoutiquesRestantes
FROM dbo.tblBoutique
WHERE entrepriseId = @EntrepriseId;

SELECT
    @@TRANCOUNT AS TransactionsOuvertes;

GO
