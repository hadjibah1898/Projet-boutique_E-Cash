/**
 * @file M09ArticleFormModal.js
 * @description Formulaire produit - SQL Server V3.
 * @module M09
 */

import React, { useState, useEffect, useRef } from "react";

import {
  Modal,
  Form,
  Row,
  Col,
  Button,
  InputGroup,
  Alert,
  Spinner,
} from "react-bootstrap";

const isActive = (value) => value === true || value === 1;

const FAMILY_LABELS = {
  COMPTAGE: "Comptage",
  CONDITIONNEMENT: "Conditionnement",
  POIDS: "Poids",
  VOLUME: "Volume",
  LONGUEUR: "Longueur",
};

const M09ArticleFormModal = ({
  show = false,
  onHide,
  editMode = false,
  currentProduct,
  formData,
  setFormData,
  onSave,
  categories = [],
  unitesMesure = [],
  boutiques = [],
  userRole = "",
}) => {
  const data = formData ?? {};
  const product = currentProduct ?? {};

  const [mode, setMode] = useState("none");
  const [quantity, setQuantity] = useState("");
  const [cost, setCost] = useState("");
  const [expiry, setExpiry] = useState("");
  const emptyLot = () => ({ quantite: "", cout: "", peremption: "" });
  const [lots, setLots] = useState(() => [emptyLot(), emptyLot()]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);

  const role = String(userRole).trim().toUpperCase();

  const canManage = ["ADMIN", "MANAGER"].includes(role);

  useEffect(() => {
    if (show) {
      setError("");
    }
  }, [show]);

  // ==========================================
  // CATÉGORIES
  // ==========================================

  const availableCategories = (
    Array.isArray(categories) ? categories : []
  ).filter(
    (category) =>
      isActive(category.btActif) ||
      (editMode &&
        String(category.categorieProduitId) ===
          String(data.categorieProduitId)),
  );

  // ==========================================
  // UNITÉS DE MESURE
  // ==========================================

  const groupedUnits = (Array.isArray(unitesMesure) ? [...unitesMesure] : [])
    .filter((unit) => isActive(unit.btActif))
    .sort((a, b) => Number(a.iOrdreTri) - Number(b.iOrdreTri))
    .reduce((groups, unit) => {
      const family = unit.vcFamille || "Autres";

      if (!groups[family]) {
        groups[family] = [];
      }

      groups[family].push(unit);

      return groups;
    }, {});

  // ==========================================
  // BOUTIQUE
  // ==========================================

  const selectedBoutiqueId = product.boutiqueId ?? data.boutiqueId;

  const selectedBoutique = (Array.isArray(boutiques) ? boutiques : []).find(
    (boutique) =>
      String(boutique.boutiqueId ?? boutique.storeId ?? boutique._id) ===
      String(selectedBoutiqueId),
  );

  const boutiqueName =
    selectedBoutique?.vcNomBoutique ??
    selectedBoutique?.vcStoreName ??
    selectedBoutique?.nom ??
    "";

  // ==========================================
  // MODIFICATION DES CHAMPS
  // ==========================================

  const handleChange = (event) => {
    if (!canManage || saving) return;

    const { name, value } = event.target;

    if (typeof setFormData !== "function") {
      setError("Formulaire non connecté.");
      return;
    }

    setFormData((previous) => ({
      ...previous,
      [name]: value,
    }));

    setError("");
  };

  // ==========================================
  // VALIDATION
  // ==========================================

  const validateForm = () => {
    if (!String(data.vcCodeProduit ?? "").trim()) {
      return "Le code du produit est obligatoire.";
    }

    if (!String(data.vcNomProduit ?? "").trim()) {
      return "Le nom du produit est obligatoire.";
    }

    const categoryId = Number(data.categorieProduitId);

    if (!Number.isInteger(categoryId) || categoryId <= 0) {
      return "Sélectionnez une catégorie.";
    }

    const price = Number(data.dcPrixVente);

    if (
      data.dcPrixVente == null ||
      data.dcPrixVente === "" ||
      !Number.isFinite(price) ||
      price < 0
    ) {
      return "Le prix de vente est invalide.";
    }

    const threshold = Number(data.dcSeuilAlerteDefaut);

    if (
      data.dcSeuilAlerteDefaut == null ||
      data.dcSeuilAlerteDefaut === "" ||
      !Number.isFinite(threshold) ||
      threshold < 0
    ) {
      return "Le seuil d'alerte est invalide.";
    }

    if (data.uniteMesureId != null && data.uniteMesureId !== "") {
      const unitId = Number(data.uniteMesureId);

      if (!Number.isInteger(unitId) || unitId <= 0) {
        return "Unité de mesure invalide.";
      }
    }

    return null;
  };

  // ==========================================
  // ENREGISTREMENT
  // ==========================================

  const handleSubmit = async (event) => {
    event.preventDefault();

    if (!canManage || submittingRef.current) {
      return;
    }

    const validationError = validateForm();

    if (validationError) {
      setError(validationError);
      return;
    }

    if (typeof onSave !== "function") {
      setError("Fonction d'enregistrement indisponible.");
      return;
    }

    try {
      submittingRef.current = true;
      setSaving(true);
      setError("");

      const stock = {};
      const today = new Date().toISOString().slice(0, 10);
      const number = (value, positive) => {
        const n = Number(value);
        if (String(value).trim() === "" || !Number.isFinite(n) || n < 0 || (positive && n === 0))
          throw new Error(positive ? "Quantité invalide." : "Coût d’achat invalide.");
        return n;
      };
      const date = (value) => {
        if (!value || value <= today) throw new Error("La date de péremption doit être future.");
        return value;
      };
      if (!editMode && mode !== "none") {
        if (mode === "lots") {
          if (lots.length < 2) throw new Error("Ajoutez au moins deux lots.");
          const dates = new Set();
          stock.lotsJson = lots.map(lot => {
            const peremption = date(lot.peremption);
            if (dates.has(peremption)) throw new Error("Les dates des lots doivent être distinctes.");
            dates.add(peremption);
            return { quantite: number(lot.quantite, true), cout: number(lot.cout, false), peremption };
          });
        } else {
          stock.dcQuantiteInitiale = number(quantity, true);
          stock.dcCoutInitial = number(cost, false);
          stock.dtPeremptionInitiale = mode === "expiry" ? date(expiry) : null;
        }
      }
      await onSave(event, stock);
    } catch (err) {
      setError(
        err.response?.data?.message ||
          err.message ||
          "Erreur lors de l'enregistrement.",
      );
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  const handleClose = () => {
    if (!submittingRef.current) {
      setError("");
      onHide?.();
    }
  };

  // ==========================================
  // INTERFACE
  // ==========================================

  return (
    <Modal
      show={show}
      onHide={handleClose}
      size="lg"
      centered
      backdrop={saving ? "static" : true}
      keyboard={!saving}
    >
      <Modal.Header closeButton={!saving} className="bg-body-tertiary text-body">
        <Modal.Title className="fw-bold">
          <iconify-icon
            icon="solar:box-bold-duotone"
            className="me-2 text-primary"
          />

          {!canManage
            ? "Détails du produit"
            : editMode
              ? "Modifier le produit"
              : "Nouveau produit"}
        </Modal.Title>
      </Modal.Header>

      <Form onSubmit={handleSubmit}>
        <Modal.Body className="p-4">
          {error && (
            <Alert variant="danger" dismissible onClose={() => setError("")}>
              {error}
            </Alert>
          )}

          {!canManage && (
            <Alert variant="info">Accès en consultation uniquement.</Alert>
          )}

          {boutiqueName && (
            <Form.Group className="mb-3">
              <Form.Label className="fw-bold">Boutique</Form.Label>

              <Form.Control
                value={boutiqueName}
                readOnly
                className="bg-body-tertiary text-body"
              />
            </Form.Group>
          )}

          <fieldset disabled={!canManage || saving}>
            {/* IMAGE */}

            <Form.Group className="mb-4">
              <Form.Label className="fw-bold">Image du produit</Form.Label>

              <div className="d-flex align-items-center gap-3">
                <div
                  className="border rounded-3 bg-body-tertiary d-flex align-items-center justify-content-center overflow-hidden"
                  style={{
                    width: 90,
                    height: 90,
                    flexShrink: 0,
                  }}
                >
                  {data.vcUrlImage ? (
                    <img
                      src={data.vcUrlImage}
                      alt="Produit"
                      className="w-100 h-100"
                      style={{
                        objectFit: "cover",
                      }}
                    />
                  ) : (
                    <iconify-icon
                      icon="solar:camera-linear"
                      className="text-muted"
                      style={{ fontSize: 32 }}
                    />
                  )}
                </div>

                <div className="flex-grow-1">
                  <Form.Control
                    type="text"
                    name="vcUrlImage"
                    value={data.vcUrlImage ?? ""}
                    onChange={handleChange}
                    placeholder="URL de l'image"
                  />

                  <Form.Text muted>Adresse de l'image du produit.</Form.Text>
                </div>
              </div>
            </Form.Group>

            {/* CODE ET CODE-BARRES */}

            <Row className="g-3 mb-3">
              <Col md={6}>
                <Form.Group>
                  <Form.Label className="fw-bold">Code produit *</Form.Label>

                  <Form.Control
                    name="vcCodeProduit"
                    value={data.vcCodeProduit ?? ""}
                    onChange={handleChange}
                    placeholder="Référence du produit"
                    required
                  />
                </Form.Group>
              </Col>

              <Col md={6}>
                <Form.Group>
                  <Form.Label className="fw-bold">Code-barres</Form.Label>

                  <Form.Control
                    name="vcCodeBarre"
                    value={data.vcCodeBarre ?? ""}
                    onChange={handleChange}
                    placeholder="Code-barres"
                  />
                </Form.Group>
              </Col>
            </Row>

            {/* NOM */}

            <Form.Group className="mb-3">
              <Form.Label className="fw-bold">Nom du produit *</Form.Label>

              <Form.Control
                name="vcNomProduit"
                value={data.vcNomProduit ?? ""}
                onChange={handleChange}
                placeholder="Nom du produit"
                required
              />
            </Form.Group>

            {/* CATÉGORIE ET UNITÉ */}

            <Row className="g-3 mb-3">
              <Col md={6}>
                <Form.Group>
                  <Form.Label className="fw-bold">Catégorie *</Form.Label>

                  <Form.Select
                    name="categorieProduitId"
                    value={data.categorieProduitId ?? ""}
                    onChange={handleChange}
                    required
                  >
                    <option value="">Sélectionner une catégorie</option>

                    {availableCategories.map((category) => (
                      <option
                        key={category.categorieProduitId}
                        value={category.categorieProduitId}
                      >
                        {category.vcNomCategorie}

                        {!isActive(category.btActif) && " (Désactivée)"}
                      </option>
                    ))}
                  </Form.Select>

                  {availableCategories.length === 0 && (
                    <Form.Text className="text-warning">
                      Aucune catégorie disponible.
                    </Form.Text>
                  )}
                </Form.Group>
              </Col>

              <Col md={6}>
                <Form.Group>
                  <Form.Label className="fw-bold">Unité de mesure</Form.Label>

                  <Form.Select
                    name="uniteMesureId"
                    value={data.uniteMesureId ?? ""}
                    onChange={handleChange}
                  >
                    <option value="">Sélectionner une unité</option>

                    {Object.entries(groupedUnits).map(([family, units]) => (
                      <optgroup
                        key={family}
                        label={FAMILY_LABELS[family] || family}
                      >
                        {units.map((unit) => (
                          <option
                            key={unit.uniteMesureId}
                            value={unit.uniteMesureId}
                          >
                            {unit.vcUniteMesure}

                            {unit.vcSymbole ? ` (${unit.vcSymbole})` : ""}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </Form.Select>

                  {Object.keys(groupedUnits).length === 0 && (
                    <Form.Text className="text-warning">
                      Aucune unité de mesure chargée.
                    </Form.Text>
                  )}
                </Form.Group>
              </Col>
            </Row>

            {/* PRIX ET SEUIL */}

            <Row className="g-3 mb-3">
              <Col md={6}>
                <Form.Group>
                  <Form.Label className="fw-bold">Prix de vente *</Form.Label>

                  <InputGroup>
                    <Form.Control
                      type="number"
                      name="dcPrixVente"
                      value={data.dcPrixVente ?? ""}
                      onChange={handleChange}
                      min="0"
                      step="0.01"
                      required
                    />

                    <InputGroup.Text>GNF</InputGroup.Text>
                  </InputGroup>
                </Form.Group>
              </Col>

              <Col md={6}>
                <Form.Group>
                  <Form.Label className="fw-bold">Seuil d'alerte</Form.Label>

                  <Form.Control
                    type="number"
                    name="dcSeuilAlerteDefaut"
                    value={data.dcSeuilAlerteDefaut ?? ""}
                    onChange={handleChange}
                    min="0"
                    step="0.001"
                    required
                  />
                </Form.Group>
              </Col>
            </Row>

            {/* DESCRIPTION */}

            <Form.Group className="mb-3">
              <Form.Label className="fw-bold">Description</Form.Label>

              <Form.Control
                as="textarea"
                rows={3}
                name="vcDescription"
                value={data.vcDescription ?? ""}
                onChange={handleChange}
                placeholder="Description du produit..."
              />
            </Form.Group>
          </fieldset>

          {/* INFORMATIONS DU STOCK */}

          {editMode && (
            <div className="border-top pt-3 mt-4">
              <h6 className="fw-bold text-primary">Informations du stock</h6>

              <Row className="g-3">
                <Col md={6}>
                  <Form.Group>
                    <Form.Label>Quantité disponible</Form.Label>

                    <Form.Control
                      value={product.dcQuantiteDisponible ?? "Non renseignée"}
                      readOnly
                      className="bg-body-tertiary text-body"
                    />
                  </Form.Group>
                </Col>

                <Col md={6}>
                  <Form.Group>
                    <Form.Label>Statut</Form.Label>

                    <Form.Control
                      value={
                        isActive(product.btActif)
                          ? "Actif"
                          : product.btActif === false || product.btActif === 0
                            ? "Désactivé"
                            : "Non renseigné"
                      }
                      readOnly
                      className="bg-body-tertiary text-body"
                    />
                  </Form.Group>
                </Col>
              </Row>
            </div>
          )}

          {!editMode && canManage && (
            <fieldset disabled={saving} className="border rounded p-3 mt-3">
              <Form.Label className="fw-bold">Stock initial</Form.Label>
              <Form.Select value={mode} onChange={e => setMode(e.target.value)} className="mb-3">
                <option value="none">Sans stock initial</option>
                <option value="simple">Stock initial sans péremption</option>
                <option value="expiry">Stock initial avec péremption</option>
                <option value="lots">Plusieurs lots avec péremption</option>
              </Form.Select>
              {(mode === "simple" || mode === "expiry") && <Row className="g-3">
                <Col md={6}><Form.Label>Quantité *</Form.Label><Form.Control type="number" min="0.001" step="0.001" required value={quantity} onChange={e => setQuantity(e.target.value)} /></Col>
                <Col md={6}><Form.Label>Coût unitaire (GNF) *</Form.Label><Form.Control type="number" min="0" step="0.01" required value={cost} onChange={e => setCost(e.target.value)} /></Col>
                {mode === "expiry" && <Col><Form.Label>Péremption *</Form.Label><Form.Control type="date" required value={expiry} onChange={e => setExpiry(e.target.value)} /></Col>}
              </Row>}
              {mode === "lots" && <>
                {lots.map((lot, i) => <div key={i} className="border rounded p-3 mb-2">
                  <strong>Lot {i + 1}</strong>
                  <Row className="g-2">
                    {[["quantite", "Quantité *", "number", "0.001", "0.001"], ["cout", "Coût unitaire (GNF) *", "number", "0", "0.01"], ["peremption", "Péremption *", "date", undefined, undefined]].map(([name, label, type, min, step]) => <Col md={4} key={name}><Form.Label>{label}</Form.Label><Form.Control required type={type} min={min} step={step} value={lot[name]} onChange={e => setLots(prev => prev.map((l, j) => j === i ? {...l, [name]: e.target.value} : l))} /></Col>)}
                  </Row>
                  {lots.length > 2 && <Button type="button" variant="outline-danger" size="sm" className="mt-2" onClick={() => setLots(prev => prev.filter((_, j) => j !== i))}>Retirer</Button>}
                </div>)}
                <Button type="button" variant="outline-primary" onClick={() => setLots(prev => [...prev, emptyLot()])}>+ Ajouter un lot</Button>
              </>}
              {mode === "simple" && <Form.Text>Aucune date de péremption ne sera envoyée.</Form.Text>}
            </fieldset>
          )}
        </Modal.Body>

        <Modal.Footer className="bg-body-tertiary text-body">
          <Button
            type="button"
            variant="secondary"
            onClick={handleClose}
            disabled={saving}
          >
            {canManage ? "Annuler" : "Fermer"}
          </Button>

          {canManage && (
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? (
                <>
                  <Spinner animation="border" size="sm" className="me-2" />
                  Enregistrement...
                </>
              ) : editMode ? (
                "Mettre à jour"
              ) : (
                "Créer le produit"
              )}
            </Button>
          )}
        </Modal.Footer>
      </Form>
    </Modal>
  );
};

export default M09ArticleFormModal;
