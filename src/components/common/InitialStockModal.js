// src/components/common/InitialStockModal.js
// Module M09 — Initialisation du stock d'un produit — SQL Server V3

import React, { useState, useEffect } from "react";
import { Modal, Button, Form, Spinner, Alert, Card } from "react-bootstrap";
import { productAPI } from "../../services/api";
import { toast } from "react-toastify";

const InitialStockModal = ({ show, onHide, product, onConfirm, onCancel }) => {
  const [loading, setLoading] = useState(false);
  const [dcQuantite, setDcQuantite] = useState("");
  const [dcPrixAchatUnitaire, setDcPrixAchatUnitaire] = useState(0);
  const [dtPeremption, setDtPeremption] = useState("");
  const [lotsJson, setLotsJson] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!product) return toast.error("Produit non spécifié.");
    if (!dcQuantite || Number(dcQuantite) <= 0) return toast.error("La quantité doit être strictement positive.");
    if (!dtPeremption) return toast.error("La date de péremption est requise.");

    setLoading(true);
    try {
      await onConfirm({
        ...product,
        dcQuantite,
        dcPrixAchatUnitaire: Number(dcPrixAchatUnitaire) || 0,
        dtPeremption,
        lotsJson
      });
    } catch (err) {
      toast.error(err.response?.data?.message || "Erreur lors de l'initialisation du stock.");
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = () => {
    setDcQuantite("");
    setDcPrixAchatUnitaire(0);
    setDtPeremption("");
    setLotsJson(null);
    onCancel();
  };

  return (
    <Modal show={show} onHide={handleCancel} size="lg" centered>
      <Modal.Header closeButton className="bg-light">
        <Modal.Title className="fw-bold">
          <iconify-icon icon="solar:package-bold-duotone" className="me-2"/> Initialisation du stock
        </Modal.Title>
      </Modal.Header>
      <Modal.Body className="p-4">
        <Alert variant="info" className="mb-3">
          Produit : <strong>{product?.vcNomProduit || "—"}</strong> (
          <span className="text-muted">{product?.vcCodeProduit || "—"}</span>
          )
        </Alert>
        <Form onSubmit={handleSubmit}>
          <Form.Group className="mb-3">
            <Form.Label>Quantité initiale</Form.Label>
            <Form.Control
              type="number"
              value={dcQuantite}
              onChange={(e) => setDcQuantite(e.target.value)}
              min="0.01"
              step="0.01"
              required
              placeholder="Quantité à ajouter"
            />
            <Form.Text className="text-muted small">
              Doit être strictement positive.
            </Form.Text>
          </Form.Group>

          <Form.Group className="mb-3">
            <Form.Label>Prix d'achat unitaire</Form.Label>
            <Form.Control
              type="number"
              value={dcPrixAchatUnitaire}
              onChange={(e) => setDcPrixAchatUnitaire(Number(e.target.value) || 0)}
              min="0"
              step="0.01"
              placeholder="Prix unitaire (optionnel)"
            />
          </Form.Group>

          <Form.Group className="mb-3">
            <Form.Label>Date de péremption</Form.Label>
            <Form.Control
              type="date"
              value={dtPeremption}
              onChange={(e) => setDtPeremption(e.target.value)}
              required
            />
          </Form.Group>

          <Form.Group className="mb-3">
            <Form.Label>Lots (optionnel, JSON)</Form.Label>
            <Form.Control
              as="textarea"
              value={lotsJson ? JSON.stringify(lotsJson) : ""}
              onChange={(e) => {
                try {
                  setLotsJson(e.target.value ? JSON.parse(e.target.value) : null);
                } catch {
                  setLotsJson(null);
                }
              }}
              rows={3}
              placeholder='[{"quantite":10,"cout":5.5,"peremption":"2025-12-01"}]'
            />
            <Form.Text className="text-muted small">
              Format JSON : tableau de lots avec quantite, cout et peremption.
            </Form.Text>
          </Form.Group>
        </Form>
      </Modal.Body>
      <Modal.Footer className="bg-light border-0 py-3">
        <Button variant="secondary" className="rounded-pill px-4" onClick={handleCancel}>
          Annuler
        </Button>
        <Button
          variant="primary"
          type="submit"
          className="rounded-pill px-4 fw-bold shadow-sm"
          disabled={loading}
          form="initial-stock-form"
        >
          {loading ? <Spinner size="sm" className="me-2"/> : ""} Initialiser le stock
        </Button>
      </Modal.Footer>
    </Modal>
  );
};

export default InitialStockModal;