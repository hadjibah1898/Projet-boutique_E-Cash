/**
 * @file ArticlesView.js
 * @description Gestion des produits et catégories.
 * Module M09 - SQL Server V3.
 */

import React, { useState, useEffect, useMemo, useRef } from "react";

import {
  Button,
  Form,
  Modal,
  Alert,
  Spinner,
  Badge,
  Table,
  Card,
  Row,
  Col,
  Dropdown,
} from "react-bootstrap";

import { toast } from "react-toastify";

import { productAPI, boutiqueAPI, refAPI } from "../services/api";

import ArticleFormModal from "./ArticleFormModal";
import SupplyModal from "./SupplyModal";
import RestockModal from "./RestockModal";

// ==============================================
// FONCTIONS UTILITAIRES
// ==============================================

const isActive = (value) => value === true || value === 1;

const isInactive = (value) => value === false || value === 0;

const formatNumber = (value) => {
  if (value == null || value === "") {
    return "—";
  }

  const number = Number(value);

  return Number.isFinite(number)
    ? number.toLocaleString("fr-FR", {
        maximumFractionDigits: 3,
      })
    : "—";
};

const formatCurrency = (value) =>
  value == null || value === "" ? "—" : `${formatNumber(value)} GNF`;

const formatDate = (value) => {
  if (!value) return "—";

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString("fr-FR", {
        timeZone: "UTC",
      });
};

const getErrorMessage = (error) =>
  error?.response?.data?.message ||
  error?.message ||
  "Une erreur est survenue.";

const extractList = (response) => {
  const data = response?.data?.data ?? response?.data ?? response;

  if (!Array.isArray(data)) {
    throw new Error("Format de réponse API invalide.");
  }

  return data;
};

const getBoutiqueId = (boutique) =>
  boutique.boutiqueId ?? boutique.storeId ?? boutique._id ?? boutique.id;

const getBoutiqueName = (boutique) =>
  boutique.vcNomBoutique ??
  boutique.vcStoreName ??
  boutique.nom ??
  boutique.vcNom ??
  "Nom non renseigné";

// Codes métier V3 et alias de compatibilité de l’API.
const getBoutiqueType = (boutique) => {
  const codes = [
    boutique?.vcCodeTypeBoutique,
    boutique?.storeTypeCode,
    boutique?.typeBoutiqueCode,
    boutique?.type,
  ].map((value) =>
    String(value ?? "")
      .trim()
      .toUpperCase(),
  );
  if (
    codes.some((code) =>
      ["MAGASIN_PRINCIPAL", "CENTRALE", "STORE"].includes(code),
    )
  )
    return "MAGASIN_PRINCIPAL";
  if (codes.some((code) => ["SECONDAIRE", "SECONDARY"].includes(code)))
    return "SECONDAIRE";
  return "INCONNU";
};

const displayStatus = (value) => {
  if (isActive(value)) {
    return <Badge bg="success">Actif</Badge>;
  }

  if (isInactive(value)) {
    return <Badge bg="secondary">Désactivé</Badge>;
  }

  return <Badge bg="warning">Inconnu</Badge>;
};

const defaultProductForm = {
  uniteMesureId: "",
  categorieProduitId: "",
  vcCodeProduit: "",
  vcNomProduit: "",
  vcDescription: "",
  vcCodeBarre: "",
  vcUrlImage: "",
  dcPrixVente: "",
  dcSeuilAlerteDefaut: 0,
};

const defaultCategoryForm = {
  categorieProduitId: null,
  vcNomCategorie: "",
  vcDescription: "",
};

const emptyLot = () => ({
  quantite: "",
  cout: "",
  peremption: "",
});

const defaultStockForm = () => ({
  mode: "simple",
  dcQuantite: "",
  dcPrixAchatUnitaire: "",
  dtPeremption: "",
  lots: [emptyLot(), emptyLot()],
});

// ==============================================
// COMPOSANT PRINCIPAL
// ==============================================

const ArticlesView = ({ userRole, boutiqueId, title }) => {
  const rawRole = String(userRole ?? "")
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
  const role = { GERANT: "MANAGER", CAISSIER: "CASHIER" }[rawRole] ?? rawRole;

  const canManage = ["ADMIN", "MANAGER"].includes(role);

  const canRead = ["ADMIN", "MANAGER", "CASHIER", "CAISSIER"].includes(role);

  // ==========================================
  // ÉTATS PRINCIPAUX
  // ==========================================

  const [legacyAction, setLegacyAction] = useState(null);
  const [products, setProducts] = useState([]);
  const [boutiques, setBoutiques] = useState([]);
  const [categories, setCategories] = useState([]);
  const [unitesMesure, setUnitesMesure] = useState([]);

  const [selectedBoutiqueId, setSelectedBoutiqueId] = useState(
    boutiqueId ? String(boutiqueId) : "",
  );

  const [loading, setLoading] = useState(false);

  const [loadingBoutiques, setLoadingBoutiques] = useState(true);

  const [error, setError] = useState("");
  const [referenceError, setReferenceError] = useState("");
  const [boutiqueError, setBoutiqueError] = useState("");
  const [categoryError, setCategoryError] = useState("");

  const [refreshKey, setRefreshKey] = useState(0);
  const [referenceKey, setReferenceKey] = useState(0);

  const [saving, setSaving] = useState(false);

  const savingRef = useRef(false);

  // ==========================================
  // FILTRES
  // ==========================================

  const [searchTerm, setSearchTerm] = useState("");
  const [filterStatus, setFilterStatus] = useState("all");

  const [filterCategorie, setFilterCategorie] = useState("all");

  const [filterUnite, setFilterUnite] = useState("all");

  // ==========================================
  // FORMULAIRE PRODUIT
  // ==========================================

  const [showModal, setShowModal] = useState(false);
  const [editMode, setEditMode] = useState(false);

  const [currentProduct, setCurrentProduct] = useState({});

  const [formData, setFormData] = useState({
    ...defaultProductForm,
  });

  // ==========================================
  // GESTION DES CATÉGORIES
  // ==========================================

  const [showCategoryModal, setShowCategoryModal] = useState(false);

  const [categoryForm, setCategoryForm] = useState({
    ...defaultCategoryForm,
  });

  // ==========================================
  // GESTION DES LOTS
  // ==========================================

  const [showLotsModal, setShowLotsModal] = useState(false);

  const [lots, setLots] = useState([]);
  const [lotsProduct, setLotsProduct] = useState(null);
  const [loadingLots, setLoadingLots] = useState(false);
  const [lotsError, setLotsError] = useState("");

  const lotsRequestRef = useRef(0);

  // ==========================================
  // INITIALISATION DU STOCK
  // ==========================================

  const [showInitialStockModal, setShowInitialStockModal] = useState(false);

  const [stockProduct, setStockProduct] = useState(null);

  const [stockForm, setStockForm] = useState(defaultStockForm);

  const [stockError, setStockError] = useState("");

  // ==========================================
  // ACTUALISATION
  // ==========================================

  const refreshData = () => {
    setRefreshKey((previous) => previous + 1);
  };

  const selectedBoutique = useMemo(() => {
    return (
      boutiques.find(
        (boutique) =>
          String(getBoutiqueId(boutique)) === String(selectedBoutiqueId),
      ) ?? null
    );
  }, [boutiques, selectedBoutiqueId]);

  const hasValidBoutique =
    Boolean(selectedBoutique) &&
    (role === "ADMIN" ||
      (Boolean(boutiqueId) &&
        String(selectedBoutiqueId) === String(boutiqueId)));
  const storeGroups = useMemo(
    () =>
      [
        { code: "MAGASIN_PRINCIPAL", label: "DÉPÔT PRINCIPAL" },
        { code: "SECONDAIRE", label: "BOUTIQUES SECONDAIRES" },
        { code: "INCONNU", label: "TYPE NON RENSEIGNÉ" },
      ].map((group) => ({
        ...group,
        stores: boutiques.filter((b) => getBoutiqueType(b) === group.code),
      })),
    [boutiques],
  );
  const selectedType = getBoutiqueType(selectedBoutique);
  const canLegacyOperate = role === "ADMIN" && hasValidBoutique && selectedType === "MAGASIN_PRINCIPAL";
  const selectedColor =
    selectedType === "MAGASIN_PRINCIPAL"
      ? "primary"
      : selectedType === "SECONDAIRE"
        ? "success"
        : "secondary";
  const selectedLabel =
    selectedType === "MAGASIN_PRINCIPAL"
      ? "Dépôt principal"
      : selectedType === "SECONDAIRE"
        ? "Boutique secondaire"
        : "Type non renseigné";

  // ==========================================
  // CHARGEMENT DES BOUTIQUES
  // ==========================================

  useEffect(() => {
    if (!canRead) return;

    let cancelled = false;

    const fetchBoutiques = async () => {
      setLoadingBoutiques(true);
      setBoutiqueError("");

      try {
        const response = await boutiqueAPI.getAll();

        let list = extractList(response);

        // Si une boutique est imposée par
        // le parent pour un utilisateur non ADMIN.
        if (role !== "ADMIN") {
          if (!boutiqueId)
            throw new Error("Aucune boutique affectée à cet utilisateur.");
          list = list.filter(
            (boutique) =>
              String(getBoutiqueId(boutique)) === String(boutiqueId),
          );
        }

        if (cancelled) return;

        setBoutiques(list);

        setSelectedBoutiqueId((previous) => {
          const requestedId = boutiqueId ? String(boutiqueId) : previous;

          const exists = list.some(
            (boutique) => String(getBoutiqueId(boutique)) === requestedId,
          );

          if (exists) {
            return requestedId;
          }

          // Sélection automatique uniquement
          // lorsqu'une seule boutique est disponible.
          if (list.length === 1) {
            return String(getBoutiqueId(list[0]));
          }

          return "";
        });
      } catch (err) {
        if (cancelled) return;

        setBoutiques([]);
        setSelectedBoutiqueId("");

        setBoutiqueError("Chargement des boutiques : " + getErrorMessage(err));
      } finally {
        if (!cancelled) {
          setLoadingBoutiques(false);
        }
      }
    };

    fetchBoutiques();

    return () => {
      cancelled = true;
    };
  }, [boutiqueId, role, canRead, referenceKey]);

  // ==========================================
  // CHARGEMENT DES UNITÉS DE MESURE
  // ==========================================

  useEffect(() => {
    if (!canRead) return;

    let cancelled = false;

    const fetchUnitesMesure = async () => {
      setReferenceError("");

      try {
        const response = await refAPI.getAll("unitOfMeasure");

        const list = extractList(response);

        if (!cancelled) {
          setUnitesMesure(list);
        }
      } catch (err) {
        if (cancelled) return;

        setUnitesMesure([]);

        setReferenceError(
          "Chargement des unités de mesure : " + getErrorMessage(err),
        );
      }
    };

    fetchUnitesMesure();

    return () => {
      cancelled = true;
    };
  }, [canRead, referenceKey]);

  // ==========================================
  // CHARGEMENT DES PRODUITS ET CATÉGORIES
  // ==========================================

  useEffect(() => {
    let cancelled = false;

    setError("");
    setCategoryError("");
    setProducts([]);
    setCategories([]);

    if (!canRead || !hasValidBoutique) {
      setLoading(false);
      return;
    }

    const fetchData = async () => {
      setLoading(true);

      try {
        const results = await Promise.allSettled([
          productAPI.getAll(selectedBoutiqueId, { limit: 0 }),

          productAPI.listCategories(selectedBoutiqueId, null),
        ]);

        if (cancelled) return;

        const [productsResult, categoriesResult] = results;

        if (productsResult.status === "fulfilled") {
          try {
            setProducts(extractList(productsResult.value));
          } catch (err) {
            setError(getErrorMessage(err));
          }
        } else {
          setError(
            "Chargement des produits : " +
              getErrorMessage(productsResult.reason),
          );
        }

        if (categoriesResult.status === "fulfilled") {
          try {
            setCategories(extractList(categoriesResult.value));
          } catch (err) {
            setCategoryError(getErrorMessage(err));
          }
        } else {
          setCategoryError(
            "Chargement des catégories : " +
              getErrorMessage(categoriesResult.reason),
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    fetchData();

    return () => {
      cancelled = true;
    };
  }, [selectedBoutiqueId, hasValidBoutique, canRead, refreshKey]);

  // ==========================================
  // CHANGEMENT DE BOUTIQUE
  // ==========================================

  const handleBoutiqueChange = (id) => {
    if (savingRef.current) return;

    const exists = boutiques.some(
      (boutique) => String(getBoutiqueId(boutique)) === String(id),
    );

    setSelectedBoutiqueId(exists ? String(id) : "");

    setProducts([]);
    setCategories([]);

    setSearchTerm("");
    setFilterStatus("all");
    setFilterCategorie("all");
    setFilterUnite("all");

    setShowModal(false);
    setShowCategoryModal(false);
    setShowLotsModal(false);
    setShowInitialStockModal(false);

    setCurrentProduct({});
    setLotsProduct(null);
    setStockProduct(null);
    setLots([]);

    lotsRequestRef.current += 1;

    setError("");
    setCategoryError("");
  };

  // ==========================================
  // OUVERTURE DU FORMULAIRE PRODUIT
  // ==========================================

  const openModal = (product = null) => {
    if (!hasValidBoutique || savingRef.current) {
      return;
    }

    if (!product && !canManage) {
      return;
    }

    setEditMode(Boolean(product));

    if (product) {
      setCurrentProduct({
        ...product,
        boutiqueId: product.boutiqueId,
      });

      setFormData({
        uniteMesureId: product.uniteMesureId ?? "",

        categorieProduitId: product.categorieProduitId ?? "",

        vcCodeProduit: product.vcCodeProduit ?? "",

        vcNomProduit: product.vcNomProduit ?? "",

        vcDescription: product.vcDescription ?? "",

        vcCodeBarre: product.vcCodeBarre ?? "",

        vcUrlImage: product.vcUrlImage ?? "",

        dcPrixVente: product.dcPrixVente ?? "",

        dcSeuilAlerteDefaut: product.dcSeuilAlerteDefaut ?? 0,
      });
    } else {
      setCurrentProduct({
        boutiqueId: Number(selectedBoutiqueId),
      });

      setFormData({
        ...defaultProductForm,
      });
    }

    setShowModal(true);
  };

  const closeModal = () => {
    setShowModal(false);
    setEditMode(false);
    setCurrentProduct({});

    setFormData({
      ...defaultProductForm,
    });
  };

  // ==========================================
  // CRÉATION ET MODIFICATION DU PRODUIT
  // ==========================================

  const handleSave = async (event, initialStock = {}) => {
    event?.preventDefault();

    if (!canManage || savingRef.current) {
      return;
    }

    if (!hasValidBoutique) {
      throw new Error("Sélectionnez une boutique autorisée.");
    }

    const categoryId = Number(formData.categorieProduitId);

    const unitId =
      formData.uniteMesureId === "" || formData.uniteMesureId == null
        ? null
        : Number(formData.uniteMesureId);

    const price = Number(formData.dcPrixVente);

    const threshold = Number(formData.dcSeuilAlerteDefaut);

    if (!String(formData.vcNomProduit).trim()) {
      throw new Error("Le nom du produit est obligatoire.");
    }

    if (!String(formData.vcCodeProduit).trim()) {
      throw new Error("Le code du produit est obligatoire.");
    }

    if (!Number.isInteger(categoryId) || categoryId <= 0) {
      throw new Error("Sélectionnez une catégorie valide.");
    }

    if (unitId !== null && (!Number.isInteger(unitId) || unitId <= 0)) {
      throw new Error("Unité de mesure invalide.");
    }

    if (
      formData.dcPrixVente === "" ||
      formData.dcPrixVente == null ||
      !Number.isFinite(price) ||
      price < 0
    ) {
      throw new Error("Prix de vente invalide.");
    }

    if (
      formData.dcSeuilAlerteDefaut === "" ||
      formData.dcSeuilAlerteDefaut == null ||
      !Number.isFinite(threshold) ||
      threshold < 0
    ) {
      throw new Error("Seuil d'alerte invalide.");
    }

    const payload = {
      categorieProduitId: categoryId,

      uniteMesureId: unitId,

      vcCodeProduit: String(formData.vcCodeProduit).trim(),

      vcNomProduit: String(formData.vcNomProduit).trim(),

      vcDescription: String(formData.vcDescription ?? "").trim() || null,

      vcCodeBarre: String(formData.vcCodeBarre ?? "").trim() || null,

      vcUrlImage: String(formData.vcUrlImage ?? "").trim() || null,

      dcPrixVente: price,

      dcSeuilAlerteDefaut: threshold,
    };

    try {
      savingRef.current = true;
      setSaving(true);

      if (editMode) {
        if (!currentProduct.produitId) {
          throw new Error("Identifiant du produit manquant.");
        }

        if (String(currentProduct.boutiqueId) !== String(selectedBoutiqueId)) {
          throw new Error("Le produit appartient à une autre boutique.");
        }

        await productAPI.update(
          currentProduct.produitId,
          selectedBoutiqueId,
          payload,
        );
      } else {
        await productAPI.create(selectedBoutiqueId, { ...payload, ...initialStock });
      }

      toast.success(
        editMode ? "Produit modifié avec succès." : "Produit créé avec succès.",
      );

      closeModal();
      refreshData();
    } catch (err) {
      throw new Error(getErrorMessage(err));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  // ==========================================
  // STATUT DU PRODUIT
  // ==========================================

  const handleProductStatus = async (product, active) => {
    if (!canManage || !hasValidBoutique || savingRef.current) {
      return;
    }

    if (String(product.boutiqueId) !== String(selectedBoutiqueId)) {
      return toast.error("Boutique du produit invalide.");
    }

    const confirmed = window.confirm(
      active
        ? `Réactiver "${product.vcNomProduit}" ?`
        : `Désactiver "${product.vcNomProduit}" ? Les données seront conservées.`,
    );

    if (!confirmed) return;

    try {
      savingRef.current = true;
      setSaving(true);

      if (active) {
        await productAPI.reactivate(product.produitId, selectedBoutiqueId);
      } else {
        await productAPI.deactivate(product.produitId, selectedBoutiqueId);
      }

      toast.success(active ? "Produit réactivé." : "Produit désactivé.");

      refreshData();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  // ==========================================
  // GESTION DES CATÉGORIES
  // ==========================================

  const openCategoryModal = () => {
    if (!hasValidBoutique) return;

    setCategoryForm({
      ...defaultCategoryForm,
    });

    setShowCategoryModal(true);
  };

  const handleEditCategory = (category) => {
    if (!canManage || saving) return;

    setCategoryForm({
      categorieProduitId: category.categorieProduitId,

      vcNomCategorie: category.vcNomCategorie ?? "",

      vcDescription: category.vcDescription ?? "",
    });
  };

  const handleSaveCategory = async (event) => {
    event.preventDefault();

    if (!canManage || !hasValidBoutique || savingRef.current) {
      return;
    }

    const name = String(categoryForm.vcNomCategorie).trim();

    if (!name) {
      toast.warning("Le nom de la catégorie est obligatoire.");

      return;
    }

    const payload = {
      vcNomCategorie: name,

      vcDescription: String(categoryForm.vcDescription ?? "").trim() || null,
    };

    try {
      savingRef.current = true;
      setSaving(true);

      if (categoryForm.categorieProduitId) {
        await productAPI.updateCategory(
          categoryForm.categorieProduitId,
          selectedBoutiqueId,
          payload,
        );
      } else {
        await productAPI.createCategory(selectedBoutiqueId, payload);
      }

      toast.success(
        categoryForm.categorieProduitId
          ? "Catégorie modifiée."
          : "Catégorie créée.",
      );

      setCategoryForm({
        ...defaultCategoryForm,
      });

      refreshData();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleCategoryStatus = async (category, active) => {
    if (!canManage || !hasValidBoutique || savingRef.current) {
      return;
    }

    const confirmed = window.confirm(
      active ? "Réactiver cette catégorie ?" : "Désactiver cette catégorie ?",
    );

    if (!confirmed) return;

    try {
      savingRef.current = true;
      setSaving(true);

      await productAPI.updateCategoryStatus(
        category.categorieProduitId,
        selectedBoutiqueId,
        active,
      );

      toast.success(active ? "Catégorie réactivée." : "Catégorie désactivée.");

      refreshData();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  // ==========================================
  // CONSULTATION DES LOTS
  // ==========================================

  const openLotsModal = async (product) => {
    if (!hasValidBoutique) return;

    const requestId = ++lotsRequestRef.current;

    setLotsProduct(product);
    setLots([]);
    setLotsError("");
    setLoadingLots(true);
    setShowLotsModal(true);

    try {
      const response = await productAPI.getLots(
        product.produitId,
        selectedBoutiqueId,
      );

      if (requestId !== lotsRequestRef.current) {
        return;
      }

      setLots(extractList(response));
    } catch (err) {
      if (requestId === lotsRequestRef.current) {
        setLotsError(getErrorMessage(err));
      }
    } finally {
      if (requestId === lotsRequestRef.current) {
        setLoadingLots(false);
      }
    }
  };

  const closeLotsModal = () => {
    lotsRequestRef.current += 1;

    setShowLotsModal(false);
    setLotsProduct(null);
    setLots([]);
    setLotsError("");
    setLoadingLots(false);
  };

  // ==========================================
  // INITIALISATION DU STOCK
  // ==========================================

  const openInitialStockModal = (product) => {
    if (!canManage || !hasValidBoutique || savingRef.current) {
      return;
    }

    setStockProduct(product);
    setStockForm(defaultStockForm());
    setStockError("");
    setShowInitialStockModal(true);
  };

  const closeInitialStockModal = () => {
    if (savingRef.current) return;

    setShowInitialStockModal(false);
    setStockProduct(null);
    setStockError("");
    setStockForm(defaultStockForm());
  };

  const handleStockChange = (event) => {
    const { name, value } = event.target;

    setStockForm((previous) => ({
      ...previous,
      [name]: value,
    }));

    setStockError("");
  };

  const handleLotChange = (index, name, value) => {
    setStockForm((previous) => ({
      ...previous,

      lots: previous.lots.map((lot, i) =>
        i === index ? { ...lot, [name]: value } : lot,
      ),
    }));

    setStockError("");
  };

  const addLot = () => {
    setStockForm((previous) => ({
      ...previous,
      lots: [...previous.lots, emptyLot()],
    }));
  };

  const removeLot = (index) => {
    setStockForm((previous) => ({
      ...previous,

      lots: previous.lots.filter((_, i) => i !== index),
    }));
  };

  const confirmInitStock = async (event) => {
    event.preventDefault();

    if (
      !canManage ||
      !stockProduct?.produitId ||
      !hasValidBoutique ||
      savingRef.current
    ) {
      return;
    }

    if (String(stockProduct.boutiqueId) !== String(selectedBoutiqueId)) {
      setStockError("Le produit appartient à une autre boutique.");

      return;
    }

    setStockError("");

    let payload;

    try {
      const today = new Date().toISOString().slice(0, 10);

      if (stockForm.mode === "simple" || stockForm.mode === "expiry") {
        const quantity = Number(stockForm.dcQuantite);

        const cost = Number(stockForm.dcPrixAchatUnitaire);

        if (
          stockForm.dcQuantite === "" ||
          !Number.isFinite(quantity) ||
          quantity <= 0
        ) {
          throw new Error("La quantité doit être supérieure à zéro.");
        }

        if (
          stockForm.dcPrixAchatUnitaire === "" ||
          !Number.isFinite(cost) ||
          cost < 0
        ) {
          throw new Error("Le coût d'achat est invalide.");
        }

        if (stockForm.mode === "expiry" && (!stockForm.dtPeremption || stockForm.dtPeremption <= today)) {
          throw new Error("La date de péremption doit être future.");
        }

        payload = {
          dcQuantite: quantity,

          dcPrixAchatUnitaire: cost,

          dtPeremption: stockForm.mode === "expiry" ? stockForm.dtPeremption : null,
        };
      } else {
        if (stockForm.lots.length < 2) {
          throw new Error("Ajoutez au moins deux lots.");
        }

        const dates = new Set();

        const validatedLots = stockForm.lots.map((lot, index) => {
          const quantity = Number(lot.quantite);

          const cost = Number(lot.cout);

          if (
            lot.quantite === "" ||
            !Number.isFinite(quantity) ||
            quantity <= 0
          ) {
            throw new Error(`Lot ${index + 1} : quantité invalide.`);
          }

          if (lot.cout === "" || !Number.isFinite(cost) || cost < 0) {
            throw new Error(`Lot ${index + 1} : coût invalide.`);
          }

          if (!lot.peremption || lot.peremption <= today) {
            throw new Error(`Lot ${index + 1} : date de péremption invalide.`);
          }

          if (dates.has(lot.peremption)) {
            throw new Error("Les dates de péremption doivent être distinctes.");
          }

          dates.add(lot.peremption);

          return {
            quantite: quantity,
            cout: cost,
            peremption: lot.peremption,
          };
        });

        payload = {
          lotsJson: validatedLots,
        };
      }

      savingRef.current = true;
      setSaving(true);

      await productAPI.initializeStock(
        stockProduct.produitId,
        selectedBoutiqueId,
        payload,
      );

      toast.success("Stock initialisé avec succès.");

      setShowInitialStockModal(false);
      setStockProduct(null);
      setStockForm(defaultStockForm());

      refreshData();
    } catch (err) {
      setStockError(getErrorMessage(err));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  // ==========================================
  // FILTRAGE DES PRODUITS
  // ==========================================

  const displayedProducts = useMemo(() => {
    const search = searchTerm.trim().toLowerCase();

    return products
      .filter((product) => {
        const matchSearch =
          !search ||
          [
            product.vcNomProduit,
            product.vcCodeProduit,
            product.vcCodeBarre,
          ].some((value) =>
            String(value ?? "")
              .toLowerCase()
              .includes(search),
          );

        const matchStatus =
          filterStatus === "all" ||
          (filterStatus === "active"
            ? isActive(product.btActif)
            : isInactive(product.btActif));

        const matchCategory =
          filterCategorie === "all" ||
          String(product.categorieProduitId) === filterCategorie;

        const matchUnit =
          filterUnite === "all" ||
          String(product.uniteMesureId) === filterUnite;

        return matchSearch && matchStatus && matchCategory && matchUnit;
      })
      .sort((a, b) => {
        const statusDifference =
          Number(isInactive(a.btActif)) - Number(isInactive(b.btActif));

        if (statusDifference !== 0) {
          return statusDifference;
        }

        return String(a.vcNomProduit ?? "").localeCompare(
          String(b.vcNomProduit ?? ""),
          "fr",
        );
      });
  }, [products, searchTerm, filterStatus, filterCategorie, filterUnite]);

  // ==========================================
  // STATISTIQUES
  // ==========================================

  const statistics = useMemo(
    () => ({
      total: products.length,

      active: products.filter((product) => isActive(product.btActif)).length,

      inactive: products.filter((product) => isInactive(product.btActif))
        .length,

      lowStock: products.filter(
        (product) =>
          isActive(product.btActif) &&
          product.dcQuantiteDisponible != null &&
          product.dcSeuilAlerteDefaut != null &&
          Number(product.dcQuantiteDisponible) <=
            Number(product.dcSeuilAlerteDefaut),
      ).length,
    }),
    [products],
  );

  // ==========================================
  // CONTRÔLE D'ACCÈS
  // ==========================================

  if (!canRead) {
    return (
      <Alert variant="warning">
        Vous n'êtes pas autorisé à accéder à la gestion opérationnelle des
        produits.
      </Alert>
    );
  }

  // ==========================================
  // INTERFACE PRINCIPALE
  // ==========================================

  return (
    <Card className="shadow-sm">
      <Card.Header className="bg-body-tertiary text-body">
        <Row className="g-2 align-items-center">
          <Col>
            <h5 className="mb-0 fw-bold">{title || "Gestion des articles"}</h5>
          </Col>

          <Col xs="auto">
            <div className="d-flex flex-wrap gap-2">
              {role === "ADMIN" && <>
                <Button variant="outline-success" size="sm" disabled={!canLegacyOperate || saving || loading} onClick={() => setLegacyAction("supply")}>Approvisionnement</Button>
                <Button variant="outline-primary" size="sm" disabled={!canLegacyOperate || saving || loading} onClick={() => setLegacyAction("transfer")}>Transfert de stock</Button>
              </>}
              <Button
                variant="outline-primary"
                size="sm"
                disabled={!hasValidBoutique || saving || loading}
                onClick={openCategoryModal}
              >
                <iconify-icon
                  icon="solar:folder-bold-duotone"
                  className="me-1"
                />
                Catégories
              </Button>

              {canManage && (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={
                    !hasValidBoutique ||
                    saving ||
                    loading ||
                    Boolean(categoryError)
                  }
                  onClick={() => openModal()}
                >
                  <iconify-icon
                    icon="solar:add-bold-duotone"
                    className="me-1"
                  />
                  Nouveau produit
                </Button>
              )}
            </div>
          </Col>
        </Row>
      </Card.Header>

      <Card.Body className="p-4">
        {/* ERREURS */}

        {boutiqueError && (
          <Alert variant="danger">
            {boutiqueError}

            <Button
              size="sm"
              variant="outline-danger"
              className="ms-2"
              onClick={() => setReferenceKey((k) => k + 1)}
            >
              Réessayer
            </Button>
          </Alert>
        )}

        {referenceError && (
          <Alert variant="warning">
            {referenceError}

            <Button
              size="sm"
              variant="outline-secondary"
              className="ms-2"
              onClick={() => setReferenceKey((k) => k + 1)}
            >
              Réessayer
            </Button>
          </Alert>
        )}

        {categoryError && <Alert variant="warning">{categoryError}</Alert>}

        {error && (
          <Alert variant="danger">
            {error}

            <Button
              size="sm"
              variant="outline-danger"
              className="ms-2"
              onClick={refreshData}
            >
              Réessayer
            </Button>
          </Alert>
        )}

        {/* BOUTIQUE ET RECHERCHE */}

        <Row className="g-3 mb-4">
          <Col md={4}>
            <Form.Group>
              <Form.Label className="fw-bold">Établissement *</Form.Label>

              <Form.Select
                value={selectedBoutiqueId}
                disabled={loadingBoutiques || saving || role !== "ADMIN"}
                onChange={(event) => handleBoutiqueChange(event.target.value)}
              >
                <option value="">
                  {loadingBoutiques
                    ? "Chargement..."
                    : "Sélectionner un établissement"}
                </option>

                {storeGroups
                  .filter((group) => group.stores.length > 0)
                  .map((group) => (
                    <optgroup key={group.code} label={group.label}>
                      {group.stores.map((boutique) => (
                        <option
                          key={getBoutiqueId(boutique)}
                          value={getBoutiqueId(boutique)}
                        >
                          {getBoutiqueName(boutique)}
                        </option>
                      ))}
                    </optgroup>
                  ))}
              </Form.Select>
            </Form.Group>
          </Col>

          <Col md={5}>
            <Form.Group>
              <Form.Label className="fw-bold">Rechercher</Form.Label>

              <Form.Control
                type="search"
                placeholder="Nom, code ou code-barres..."
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                disabled={!hasValidBoutique}
              />
            </Form.Group>
          </Col>

          <Col md={3} className="d-flex align-items-end">
            <Button
              variant="outline-secondary"
              disabled={loading || saving || !hasValidBoutique}
              onClick={refreshData}
            >
              {loading ? (
                <Spinner animation="border" size="sm" className="me-2" />
              ) : (
                <iconify-icon icon="solar:refresh-bold" className="me-2" />
              )}
              Actualiser
            </Button>
          </Col>
        </Row>

        {selectedBoutique && (
          <Card
            className={`mb-4 shadow-sm border-0 border-start border-4 border-${selectedColor}`}
          >
            <Card.Body className="d-flex align-items-center gap-3">
              <div className={`rounded p-3 bg-body-tertiary text-${selectedColor}`}>
                <iconify-icon
                  icon={
                    selectedType === "MAGASIN_PRINCIPAL"
                      ? "solar:box-bold-duotone"
                      : "solar:shop-bold-duotone"
                  }
                  style={{ fontSize: 36 }}
                />
              </div>
              <div>
                <Badge bg={selectedColor} className="mb-2">
                  {selectedLabel}
                </Badge>
                <h5 className="fw-bold mb-1">
                  {getBoutiqueName(selectedBoutique)}
                </h5>
                <div className="text-muted small">
                  {[
                    selectedBoutique.vcCodeBoutique ?? selectedBoutique.code,
                    selectedBoutique.vcAdresse ?? selectedBoutique.adresse,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              </div>
            </Card.Body>
          </Card>
        )}

        {!hasValidBoutique && !loadingBoutiques && (
          <Alert variant="info">
            Sélectionnez une boutique pour consulter ses produits et catégories.
          </Alert>
        )}

        {loading && (
          <div className="text-center py-5">
            <Spinner animation="border" />

            <p className="mt-3 text-muted">Chargement des produits...</p>
          </div>
        )}

        {hasValidBoutique && !loading && !error && (
          <>
            {/* STATISTIQUES */}

            <Row className="g-3 mb-4">
              {[
                {
                  label: "Produits",
                  value: statistics.total,
                  color: "primary",
                },
                {
                  label: "Actifs",
                  value: statistics.active,
                  color: "success",
                },
                {
                  label: "Désactivés",
                  value: statistics.inactive,
                  color: "secondary",
                },
                {
                  label: "Stocks faibles",
                  value: statistics.lowStock,
                  color: "danger",
                },
              ].map((stat) => (
                <Col xs={6} md={3} key={stat.label}>
                  <Card className="h-100 border-0 shadow-sm">
                    <Card.Body className="text-center">
                      <h4 className={`fw-bold text-${stat.color}`}>
                        {stat.value}
                      </h4>

                      <span className="text-muted">{stat.label}</span>
                    </Card.Body>
                  </Card>
                </Col>
              ))}
            </Row>

            {/* FILTRES */}

            <Row className="g-3 mb-4">
              <Col md={4}>
                <Form.Label>Statut</Form.Label>

                <Form.Select
                  value={filterStatus}
                  onChange={(event) => setFilterStatus(event.target.value)}
                >
                  <option value="all">Tous</option>
                  <option value="active">Actifs</option>
                  <option value="inactive">Désactivés</option>
                </Form.Select>
              </Col>

              <Col md={4}>
                <Form.Label>Catégorie</Form.Label>

                <Form.Select
                  value={filterCategorie}
                  onChange={(event) => setFilterCategorie(event.target.value)}
                >
                  <option value="all">Toutes les catégories</option>

                  {categories.map((category) => (
                    <option
                      key={category.categorieProduitId}
                      value={category.categorieProduitId}
                    >
                      {category.vcNomCategorie}
                    </option>
                  ))}
                </Form.Select>
              </Col>

              <Col md={4}>
                <Form.Label>Unité de mesure</Form.Label>

                <Form.Select
                  value={filterUnite}
                  onChange={(event) => setFilterUnite(event.target.value)}
                >
                  <option value="all">Toutes les unités</option>

                  {unitesMesure.map((unit) => (
                    <option key={unit.uniteMesureId} value={unit.uniteMesureId}>
                      {unit.vcUniteMesure}

                      {unit.vcSymbole ? ` (${unit.vcSymbole})` : ""}
                    </option>
                  ))}
                </Form.Select>
              </Col>
            </Row>

            {/* TABLEAU DES PRODUITS */}

            <div className="text-muted small mb-3">
              {displayedProducts.length} produit(s) affiché(s)
            </div>

            <Table responsive hover striped className="align-middle mb-0">
              <thead className="table-group-divider">
                <tr>
                  <th>Référence</th>
                  <th>Produit</th>
                  <th>Catégorie</th>
                  <th>Unité</th>
                  <th>Prix de vente</th>
                  <th>Stock</th>
                  <th>Seuil</th>
                  <th>Alerte</th>
                  <th>Statut</th>
                  <th>Actions</th>
                </tr>
              </thead>

              <tbody>
                {displayedProducts.length === 0 && (
                  <tr>
                    <td colSpan={10} className="text-center py-5 text-muted">
                      Aucun produit trouvé.
                    </td>
                  </tr>
                )}

                {displayedProducts.map((product) => {
                  const hasStock = product.dcQuantiteDisponible != null;

                  const hasThreshold = product.dcSeuilAlerteDefaut != null;

                  const lowStock =
                    hasStock &&
                    hasThreshold &&
                    Number(product.dcQuantiteDisponible) <=
                      Number(product.dcSeuilAlerteDefaut);

                  return (
                    <tr key={product.produitId}>
                      <td>
                        <span className="fw-semibold">
                          {product.vcCodeProduit || "—"}
                        </span>
                      </td>

                      <td>
                        <div className="d-flex align-items-center gap-2">
                          {product.vcUrlImage && (
                            <img
                              src={product.vcUrlImage}
                              alt=""
                              className="rounded border"
                              style={{
                                width: 40,
                                height: 40,
                                objectFit: "cover",
                              }}
                            />
                          )}

                          <div>
                            <div className="fw-semibold">
                              {product.vcNomProduit}
                            </div>

                            {product.vcCodeBarre && (
                              <small className="text-muted">
                                {product.vcCodeBarre}
                              </small>
                            )}
                          </div>
                        </div>
                      </td>

                      <td>{product.vcNomCategorie ?? "—"}</td>

                      <td>
                        {product.vcUniteMesure ?? "—"}

                        {product.vcSymbole ? ` (${product.vcSymbole})` : ""}
                      </td>

                      <td className="text-nowrap fw-semibold">
                        {formatCurrency(product.dcPrixVente)}
                      </td>

                      <td>{formatNumber(product.dcQuantiteDisponible)}</td>

                      <td>{formatNumber(product.dcSeuilAlerteDefaut)}</td>

                      <td>
                        {!hasStock || !hasThreshold ? (
                          "—"
                        ) : lowStock ? (
                          <Badge bg="danger">Stock faible</Badge>
                        ) : (
                          <Badge bg="success">Normal</Badge>
                        )}
                      </td>

                      <td>{displayStatus(product.btActif)}</td>

                      <td>
                        <Dropdown>
                          <Dropdown.Toggle
                            size="sm"
                            variant="outline-secondary"
                            disabled={saving}
                          >
                            Actions
                          </Dropdown.Toggle>

                          <Dropdown.Menu>
                            <Dropdown.Item onClick={() => openModal(product)}>
                              {canManage ? "Modifier" : "Consulter"}
                            </Dropdown.Item>

                            <Dropdown.Item
                              onClick={() => openLotsModal(product)}
                            >
                              Consulter les lots
                            </Dropdown.Item>

                            {canManage && (
                              <>
                                {isActive(product.btActif) &&
                                  hasStock &&
                                  Number(product.dcQuantiteDisponible) ===
                                    0 && (
                                    <Dropdown.Item
                                      onClick={() =>
                                        openInitialStockModal(product)
                                      }
                                    >
                                      Initialiser le stock
                                    </Dropdown.Item>
                                  )}

                                <Dropdown.Divider />

                                {isActive(product.btActif) && (
                                  <Dropdown.Item
                                    className="text-danger"
                                    onClick={() =>
                                      handleProductStatus(product, false)
                                    }
                                  >
                                    Désactiver
                                  </Dropdown.Item>
                                )}

                                {isInactive(product.btActif) && (
                                  <Dropdown.Item
                                    className="text-success"
                                    onClick={() =>
                                      handleProductStatus(product, true)
                                    }
                                  >
                                    Réactiver
                                  </Dropdown.Item>
                                )}
                              </>
                            )}
                          </Dropdown.Menu>
                        </Dropdown>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </>
        )}
      </Card.Body>

      {/* =================================
                MODALE PRODUIT M09
            ================================= */}

      {showModal && (
        <ArticleFormModal
          show={showModal}
          onHide={closeModal}
          editMode={editMode}
          currentProduct={currentProduct}
          formData={formData}
          setFormData={setFormData}
          onSave={handleSave}
          categories={categories}
          unitesMesure={unitesMesure}
          boutiques={boutiques}
          userRole={role}
        />
      )}

      {/* =================================
                MODALE CATÉGORIES
            ================================= */}

      <Modal
        show={showCategoryModal}
        onHide={() => {
          if (!savingRef.current) {
            setShowCategoryModal(false);
          }
        }}
        size="lg"
        centered
        backdrop={saving ? "static" : true}
        keyboard={!saving}
      >
        <Modal.Header closeButton={!saving}>
          <Modal.Title>Gestion des catégories</Modal.Title>
        </Modal.Header>

        <Modal.Body>
          {selectedBoutique && (
            <p className="text-muted">
              Boutique : <strong>{getBoutiqueName(selectedBoutique)}</strong>
            </p>
          )}

          {categoryError && <Alert variant="danger">{categoryError}</Alert>}

          {canManage && (
            <Form
              onSubmit={handleSaveCategory}
              className="border rounded p-3 mb-4"
            >
              <h6 className="fw-bold mb-3">
                {categoryForm.categorieProduitId
                  ? "Modifier la catégorie"
                  : "Nouvelle catégorie"}
              </h6>

              <Form.Group className="mb-3">
                <Form.Label>Nom de la catégorie *</Form.Label>

                <Form.Control
                  required
                  disabled={saving}
                  value={categoryForm.vcNomCategorie}
                  onChange={(event) =>
                    setCategoryForm((previous) => ({
                      ...previous,
                      vcNomCategorie: event.target.value,
                    }))
                  }
                />
              </Form.Group>

              <Form.Group className="mb-3">
                <Form.Label>Description</Form.Label>

                <Form.Control
                  as="textarea"
                  rows={2}
                  disabled={saving}
                  value={categoryForm.vcDescription}
                  onChange={(event) =>
                    setCategoryForm((previous) => ({
                      ...previous,
                      vcDescription: event.target.value,
                    }))
                  }
                />
              </Form.Group>

              <div className="d-flex gap-2">
                <Button type="submit" disabled={saving}>
                  {saving
                    ? "Enregistrement..."
                    : categoryForm.categorieProduitId
                      ? "Modifier"
                      : "Créer"}
                </Button>

                {categoryForm.categorieProduitId && (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={saving}
                    onClick={() =>
                      setCategoryForm({
                        ...defaultCategoryForm,
                      })
                    }
                  >
                    Annuler
                  </Button>
                )}
              </div>
            </Form>
          )}

          <Table responsive hover className="align-middle">
            <thead className="table-group-divider">
              <tr>
                <th>Catégorie</th>
                <th>Description</th>
                <th>Statut</th>

                {canManage && <th>Actions</th>}
              </tr>
            </thead>

            <tbody>
              {loading && (
                <tr>
                  <td colSpan={canManage ? 4 : 3} className="text-center">
                    <Spinner animation="border" size="sm" />
                  </td>
                </tr>
              )}

              {!loading && categories.length === 0 && (
                <tr>
                  <td
                    colSpan={canManage ? 4 : 3}
                    className="text-center text-muted"
                  >
                    Aucune catégorie disponible.
                  </td>
                </tr>
              )}

              {categories.map((category) => (
                <tr key={category.categorieProduitId}>
                  <td className="fw-semibold">{category.vcNomCategorie}</td>

                  <td>{category.vcDescription || "—"}</td>

                  <td>{displayStatus(category.btActif)}</td>

                  {canManage && (
                    <td>
                      <div className="d-flex gap-2">
                        <Button
                          size="sm"
                          variant="outline-primary"
                          disabled={saving}
                          onClick={() => handleEditCategory(category)}
                        >
                          Modifier
                        </Button>

                        {isActive(category.btActif) && (
                          <Button
                            size="sm"
                            variant="outline-danger"
                            disabled={saving}
                            onClick={() =>
                              handleCategoryStatus(category, false)
                            }
                          >
                            Désactiver
                          </Button>
                        )}

                        {isInactive(category.btActif) && (
                          <Button
                            size="sm"
                            variant="outline-success"
                            disabled={saving}
                            onClick={() => handleCategoryStatus(category, true)}
                          >
                            Réactiver
                          </Button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </Table>
        </Modal.Body>

        <Modal.Footer>
          <Button
            variant="secondary"
            disabled={saving}
            onClick={() => setShowCategoryModal(false)}
          >
            Fermer
          </Button>
        </Modal.Footer>
      </Modal>

      {/* =================================
                MODALE CONSULTATION DES LOTS
            ================================= */}

      <Modal show={showLotsModal} onHide={closeLotsModal} size="xl" centered>
        <Modal.Header closeButton>
          <Modal.Title>Lots du produit</Modal.Title>
        </Modal.Header>

        <Modal.Body>
          <h6 className="fw-bold mb-3">{lotsProduct?.vcNomProduit}</h6>

          {lotsError && (
            <Alert variant="danger">
              {lotsError}

              <Button
                size="sm"
                variant="outline-danger"
                className="ms-2"
                onClick={() => openLotsModal(lotsProduct)}
              >
                Réessayer
              </Button>
            </Alert>
          )}

          {loadingLots ? (
            <div className="text-center py-4">
              <Spinner animation="border" />
            </div>
          ) : (
            !lotsError && (
              <Table responsive hover className="align-middle">
                <thead className="table-group-divider">
                  <tr>
                    <th>Lot</th>
                    <th>Quantité initiale</th>
                    <th>Quantité restante</th>
                    <th>Réception</th>
                    <th>Péremption</th>
                    <th>Jours restants</th>
                    <th>Statut</th>
                  </tr>
                </thead>

                <tbody>
                  {lots.length === 0 && (
                    <tr>
                      <td colSpan={7} className="text-center py-4 text-muted">
                        Aucun lot de péremption enregistré.
                      </td>
                    </tr>
                  )}

                  {lots.map((lot) => (
                    <tr key={lot.lotProduitId}>
                      <td>#{lot.lotProduitId}</td>

                      <td>{formatNumber(lot.dcQuantiteInitiale)}</td>

                      <td>{formatNumber(lot.dcQuantiteRestante)}</td>

                      <td>{formatDate(lot.dtReception)}</td>

                      <td>{formatDate(lot.dtPeremption)}</td>

                      <td>
                        {lot.iJoursRestants == null ? (
                          "—"
                        ) : Number(lot.iJoursRestants) < 0 ? (
                          <Badge bg="danger">Expiré</Badge>
                        ) : (
                          <Badge
                            bg={
                              Number(lot.iJoursRestants) <= 30
                                ? "warning"
                                : "success"
                            }
                          >
                            {lot.iJoursRestants} jour(s)
                          </Badge>
                        )}
                      </td>

                      <td>{displayStatus(lot.btActif)}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )
          )}
        </Modal.Body>

        <Modal.Footer>
          <Button variant="secondary" onClick={closeLotsModal}>
            Fermer
          </Button>
        </Modal.Footer>
      </Modal>

      {/* =================================
                MODALE INITIALISATION DU STOCK
            ================================= */}

      <Modal
        show={showInitialStockModal}
        onHide={closeInitialStockModal}
        size="lg"
        centered
        backdrop={saving ? "static" : true}
        keyboard={!saving}
      >
        <Modal.Header closeButton={!saving}>
          <Modal.Title>Initialisation du stock</Modal.Title>
        </Modal.Header>

        <Form onSubmit={confirmInitStock}>
          <Modal.Body>
            <h6 className="fw-bold">{stockProduct?.vcNomProduit}</h6>

            <Alert variant="info">
              Cette opération est réservée aux produits dont le stock n'a jamais
              été initialisé. Le serveur vérifiera l'historique du produit.
            </Alert>

            {stockError && <Alert variant="danger">{stockError}</Alert>}

            <fieldset disabled={saving}>
              <Form.Group className="mb-4">
                <Form.Label className="fw-bold">
                  Mode d'initialisation
                </Form.Label>

                <Form.Select
                  name="mode"
                  value={stockForm.mode}
                  onChange={handleStockChange}
                >
                  <option value="simple">Stock initial sans péremption</option>
                  <option value="expiry">Stock initial avec péremption</option>

                  <option value="lots">Plusieurs lots</option>
                </Form.Select>
              </Form.Group>

              {stockForm.mode !== "lots" ? (
                <Row className="g-3">
                  <Col md={6}>
                    <Form.Label>Quantité initiale *</Form.Label>

                    <Form.Control
                      type="number"
                      name="dcQuantite"
                      min="0.001"
                      step="0.001"
                      required
                      value={stockForm.dcQuantite}
                      onChange={handleStockChange}
                    />
                  </Col>

                  <Col md={6}>
                    <Form.Label>Coût d'achat unitaire (GNF) *</Form.Label>

                    <Form.Control
                      type="number"
                      name="dcPrixAchatUnitaire"
                      min="0"
                      step="0.01"
                      required
                      value={stockForm.dcPrixAchatUnitaire}
                      onChange={handleStockChange}
                    />
                  </Col>

                  {stockForm.mode === "expiry" && <Col md={12}>
                    <Form.Label>Date de péremption *</Form.Label>

                    <Form.Control
                      type="date"
                      name="dtPeremption"
                      value={stockForm.dtPeremption}
                      onChange={handleStockChange}
                    />
                  </Col>}
                </Row>
              ) : (
                <>
                  {stockForm.lots.map((lot, index) => (
                    <Card key={index} className="mb-3">
                      <Card.Body>
                        <div className="d-flex justify-content-between align-items-center mb-3">
                          <h6 className="mb-0">Lot {index + 1}</h6>

                          {stockForm.lots.length > 2 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline-danger"
                              onClick={() => removeLot(index)}
                            >
                              Retirer
                            </Button>
                          )}
                        </div>

                        <Row className="g-3">
                          <Col md={4}>
                            <Form.Label>Quantité *</Form.Label>

                            <Form.Control
                              type="number"
                              min="0.001"
                              step="0.001"
                              required
                              value={lot.quantite}
                              onChange={(event) =>
                                handleLotChange(
                                  index,
                                  "quantite",
                                  event.target.value,
                                )
                              }
                            />
                          </Col>

                          <Col md={4}>
                            <Form.Label>Coût unitaire *</Form.Label>

                            <Form.Control
                              type="number"
                              min="0"
                              step="0.01"
                              required
                              value={lot.cout}
                              onChange={(event) =>
                                handleLotChange(
                                  index,
                                  "cout",
                                  event.target.value,
                                )
                              }
                            />
                          </Col>

                          <Col md={4}>
                            <Form.Label>Péremption *</Form.Label>

                            <Form.Control
                              type="date"
                              required
                              value={lot.peremption}
                              onChange={(event) =>
                                handleLotChange(
                                  index,
                                  "peremption",
                                  event.target.value,
                                )
                              }
                            />
                          </Col>
                        </Row>
                      </Card.Body>
                    </Card>
                  ))}

                  <Button
                    type="button"
                    variant="outline-primary"
                    onClick={addLot}
                  >
                    + Ajouter un lot
                  </Button>
                </>
              )}
            </fieldset>
          </Modal.Body>

          <Modal.Footer>
            <Button
              type="button"
              variant="secondary"
              disabled={saving}
              onClick={closeInitialStockModal}
            >
              Annuler
            </Button>

            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? (
                <>
                  <Spinner animation="border" size="sm" className="me-2" />
                  Initialisation...
                </>
              ) : (
                "Initialiser le stock"
              )}
            </Button>
          </Modal.Footer>
        </Form>
      </Modal>
      {canLegacyOperate && legacyAction === "supply" && <SupplyModal show storeId={selectedBoutiqueId} onHide={() => setLegacyAction(null)} onSuccess={() => { setLegacyAction(null); setRefreshKey(k => k + 1); }} />}
      {canLegacyOperate && legacyAction === "transfer" && <RestockModal show sourceStoreId={selectedBoutiqueId} onHide={() => setLegacyAction(null)} onSuccess={() => { setLegacyAction(null); setRefreshKey(k => k + 1); }} />}
    </Card>
  );
};

export default ArticlesView;
