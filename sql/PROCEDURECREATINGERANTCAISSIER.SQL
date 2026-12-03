USE [GestionsBoutiquesV3];
GO

SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
GO

BEGIN TRY

    BEGIN TRANSACTION;

    DECLARE @Gerant NVARCHAR(MAX);
    DECLARE @Caissier NVARCHAR(MAX);
    DECLARE @ControleGlobal NVARCHAR(MAX);
    DECLARE @ControleBoutique NVARCHAR(MAX);

    /* 1. Recuperation des procedures existantes */

    SET @Gerant = OBJECT_DEFINITION(
        OBJECT_ID(N'dbo.uspCreerGerant')
    );

    SET @Caissier = OBJECT_DEFINITION(
        OBJECT_ID(N'dbo.uspCreerCaissier')
    );

    IF @Gerant IS NULL OR @Caissier IS NULL
        THROW 51900,
        N'Les procedures existantes sont introuvables.',
        1;

    /* 2. Normalisation des fins de ligne */

    SET @Gerant = REPLACE(
        @Gerant, CHAR(13), ''
    );

    SET @Caissier = REPLACE(
        @Caissier, CHAR(13), ''
    );

    /* 3. Verification avant modification */

    IF CHARINDEX(
        'tblUtilisateurRoleGlobal', @Gerant
    ) > 0
    OR CHARINDEX(
        'tblUtilisateurRoleGlobal', @Caissier
    ) > 0
        THROW 51901,
        N'Controle global deja present. Migration interrompue.',
        1;

    /*
       Cette migration utilise les definitions
       completes fournies dans le fichier SQL.
       Elle ne doit pas modifier automatiquement
       une definition dont la structure a change.
    */

    THROW 51902,
    N'Utilisez le script complet ALTER PROCEDURE fourni dans 01_Migration.sql.',
    1;

    COMMIT TRANSACTION;

END TRY
BEGIN CATCH

    IF XACT_STATE() <> 0
        ROLLBACK TRANSACTION;

    THROW;

END CATCH;
GO