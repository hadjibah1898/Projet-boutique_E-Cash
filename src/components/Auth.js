// src/components/Auth.js
import React, { useState } from 'react';
import { Container, Row, Col, Card, Form, Button, Alert, Spinner, Modal, InputGroup } from 'react-bootstrap';
import { Link, useLocation } from 'react-router-dom';
import { authAPI } from '../services/api';

const Auth = ({ onLogin }) => {
  const location = useLocation();
  const [formData, setFormData] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotMessage, setForgotMessage] = useState({ type: '', text: '' });

  const handleChange = ({ target: { name, value } }) => {
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    if (loading) return;
    setError('');
    setLoading(true);
    try {
      const response = await authAPI.login(formData.email.trim(), formData.password);
      const payload = response?.data?.data ?? response?.data ?? response;
      const { token, user } = payload || {};
      if (!token || !user?.userId) throw new Error('Réponse de connexion invalide.');
      const role = user.roleCode === 'CAISSIER' ? 'CASHIER' : user.roleCode;
      if (!['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'CASHIER'].includes(role)) {
        throw new Error('Rôle non autorisé.');
      }
      const storeId = role === 'SUPER_ADMIN' ? null : (user.storeId ?? null);
      if (['MANAGER', 'CASHIER'].includes(role) && !storeId) {
        throw new Error('Aucune boutique autorisée.');
      }
      const nom = `${user.vcFirstName || ''} ${user.vcLastName || ''}`.trim();
      await onLogin(token, user.userId, role, nom, storeId, false);
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Erreur de connexion.');
    } finally {
      setLoading(false);
    }
  };

  const openForgot = () => {
    setForgotEmail(formData.email.includes('@') ? formData.email.trim() : '');
    setForgotMessage({ type: '', text: '' });
    setShowForgotModal(true);
  };
  const closeForgot = () => {
    if (!forgotLoading) setShowForgotModal(false);
  };
  const handleForgotSubmit = async (e) => {
    e.preventDefault();
    if (forgotLoading) return;
    setForgotLoading(true);
    setForgotMessage({ type: '', text: '' });
    try {
      await authAPI.forgotPassword(forgotEmail.trim());
      setForgotMessage({ type: 'success', text: 'Si un compte correspond à cette adresse, les instructions de réinitialisation pourront vous être envoyées.' });
    } catch (err) {
      setForgotMessage({ type: 'danger', text: err.response?.data?.message || 'Impossible de traiter la demande.' });
    } finally {
      setForgotLoading(false);
    }
  };

  return (
    <div className="min-vh-100 bg-body-tertiary d-flex align-items-center py-4">
      <Container>
        <Row className="justify-content-center">
          <Col xs={12} sm={11} md={12} lg={10} xl={9} xxl={8}>
            <Card className="border-0 rounded-4 shadow-lg overflow-hidden">
              <Row className="g-0">
                <Col md={5} className="d-none d-md-flex flex-column justify-content-center bg-primary bg-gradient text-white p-4 p-lg-5">
                  <div className="d-flex align-items-center gap-2 mb-5">
                    <iconify-icon icon="solar:widget-5-bold-duotone" class="fs-2" aria-hidden="true" />
                    <span className="fs-3 fw-bold">StockDash</span>
                  </div>
                  <h2 className="fw-bold mb-3">Gestion de stock simplifiée.</h2>
                  <p className="opacity-75 mb-4">Pilotez votre établissement et retrouvez votre espace de gestion.</p>
                  <div className="d-flex align-items-center gap-2 mb-3"><iconify-icon icon="solar:shield-check-bold" aria-hidden="true" /> Accès sécurisé</div>
                  <div className="d-flex align-items-center gap-2"><iconify-icon icon="solar:shop-bold" aria-hidden="true" /> Gestion multi-boutiques</div>
                </Col>
                <Col xs={12} md={7}>
                  <Card.Body className="p-4 p-lg-5">
                    <div className="d-md-none d-flex align-items-center gap-2 text-primary mb-4">
                      <iconify-icon icon="solar:widget-5-bold-duotone" class="fs-2" aria-hidden="true" />
                      <span className="fs-3 fw-bold">StockDash</span>
                    </div>
                    <h1 className="h3 fw-bold mb-2">Connexion</h1>
                    <p className="text-body-secondary mb-4">Accédez à votre espace de gestion.</p>
                    {location.state?.message && <Alert variant="success">{location.state.message}</Alert>}
                    {error && <Alert variant="danger">{error}</Alert>}
                    <Form onSubmit={handleLogin}>
                      <Form.Group className="mb-3" controlId="loginIdentifier">
                        <Form.Label className="fw-semibold small">Email ou téléphone</Form.Label>
                        <InputGroup>
                          <InputGroup.Text className="bg-body-tertiary"><iconify-icon icon="solar:user-linear" aria-hidden="true" /></InputGroup.Text>
                          <Form.Control className="py-3" type="text" name="email" value={formData.email} onChange={handleChange} placeholder="Email ou numéro de téléphone" autoComplete="username" required disabled={loading} />
                        </InputGroup>
                      </Form.Group>
                      <Form.Group className="mb-3" controlId="loginPassword">
                        <Form.Label className="fw-semibold small">Mot de passe</Form.Label>
                        <InputGroup>
                          <InputGroup.Text className="bg-body-tertiary"><iconify-icon icon="solar:lock-password-linear" aria-hidden="true" /></InputGroup.Text>
                          <Form.Control className="py-3" type={showPassword ? 'text' : 'password'} name="password" value={formData.password} onChange={handleChange} autoComplete="current-password" placeholder="Mot de passe" required disabled={loading} />
                          <Button type="button" variant="outline-secondary" aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'} aria-pressed={showPassword} onClick={() => setShowPassword(prev => !prev)}><iconify-icon icon={showPassword ? 'solar:eye-bold' : 'solar:eye-closed-bold'} aria-hidden="true" /></Button>
                        </InputGroup>
                      </Form.Group>
                      <div className="text-end mb-4"><Button type="button" variant="link" className="p-0 small text-decoration-none" onClick={openForgot} disabled={loading}>Mot de passe oublié ?</Button></div>
                      <Button type="submit" variant="primary" className="w-100 py-3 fw-semibold rounded-3 shadow-sm" disabled={loading}>
                        {loading ? <><Spinner animation="border" size="sm" className="me-2" aria-hidden="true" />Connexion en cours...</> : 'Se connecter'}
                      </Button>
                    </Form>
                    <hr className="my-4" />
                    <p className="text-center text-body-secondary small">Pas encore de compte ?</p>
                    <Button as={Link} to="/register" variant="outline-primary" className="w-100 py-2 fw-semibold rounded-3">Créer un compte</Button>
                  </Card.Body>
                </Col>
              </Row>
            </Card>
          </Col>
        </Row>
      </Container>
      <Modal show={showForgotModal} onHide={closeForgot} centered backdrop={forgotLoading ? 'static' : true} keyboard={!forgotLoading}>
        <Modal.Header closeButton={!forgotLoading}><Modal.Title className="h5">Réinitialisation du mot de passe</Modal.Title></Modal.Header>
        <Form onSubmit={handleForgotSubmit}>
          <Modal.Body>
            <p className="text-body-secondary small">Saisissez l'adresse email associée à votre compte.</p>
            {forgotMessage.text && <Alert variant={forgotMessage.type}>{forgotMessage.text}</Alert>}
            <Form.Group controlId="forgotEmail"><Form.Label>Adresse email</Form.Label><Form.Control type="email" autoComplete="email" required value={forgotEmail} disabled={forgotLoading} onChange={e => setForgotEmail(e.target.value)} /></Form.Group>
          </Modal.Body>
          <Modal.Footer>
            <Button type="button" variant="outline-secondary" onClick={closeForgot} disabled={forgotLoading}>Fermer</Button>
            <Button type="submit" variant="primary" disabled={forgotLoading || forgotMessage.type === 'success'}>{forgotLoading ? <><Spinner size="sm" animation="border" className="me-2" />Envoi...</> : 'Envoyer'}</Button>
          </Modal.Footer>
        </Form>
      </Modal>
    </div>
  );
};

export default Auth;
