// src/components/Register.js
import React, { useState, useEffect, useCallback } from 'react';
import { Container, Row, Col, Form, Button, Alert, Spinner, ProgressBar, Badge, InputGroup } from 'react-bootstrap';
import { useNavigate } from 'react-router-dom';
import { authAPI } from '../services/api';
import './Auth.css';
import './Register.css';

const Register = () => {
    const [formData, setFormData] = useState({
        vcLastName: '',
        vcFirstName: '',
        vcEmail: '',
        vcPhoneNumber: '',
        password: '',
        confirmPassword: '',
        vcCompanyName: ''
    });

    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [fieldErrors, setFieldErrors] = useState({});
    const [passwordStrength, setPasswordStrength] = useState({ score: 0, label: 'Vide', color: 'secondary', progress: 0 });
    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);

    const navigate = useNavigate();

    const checkPasswordStrength = useCallback((pass) => {
        if (!pass) {
            setPasswordStrength({ score: 0, label: 'Vide', color: 'secondary', progress: 0 });
            return;
        }
        let score = 0;
        if (pass.length >= 8) score++;
        if (pass.length >= 10) score++;
        if (/[A-Z]/.test(pass)) score++;
        if (/[0-9]/.test(pass)) score++;
        if (/[^A-Za-z0-9]/.test(pass)) score++;

        if (score <= 1) setPasswordStrength({ score, label: 'Très Faible', color: 'danger', progress: 20 });
        else if (score === 2) setPasswordStrength({ score, label: 'Faible', color: 'warning', progress: 40 });
        else if (score === 3) setPasswordStrength({ score, label: 'Moyen', color: 'info', progress: 60 });
        else if (score === 4) setPasswordStrength({ score, label: 'Fort', color: 'primary', progress: 85 });
        else setPasswordStrength({ score, label: 'Excellent', color: 'success', progress: 100 });
    }, []);

    useEffect(() => {
        checkPasswordStrength(formData.password);
    }, [formData.password, checkPasswordStrength]);

    const handleChange = (e) => {
        const { name, value } = e.target;
        setFormData(previous => ({ ...previous, [name]: value }));
        setFieldErrors(previous => ({ ...previous, [name]: undefined }));
    };

    const validateForm = () => {
        const errors = {};
        const email = formData.vcEmail.trim();
        const phone = formData.vcPhoneNumber.trim();
        if (!formData.vcLastName.trim() || formData.vcLastName.trim().length > 50) errors.vcLastName = "Nom obligatoire (50 caractères maximum).";
        if (!formData.vcFirstName.trim() || formData.vcFirstName.trim().length > 50) errors.vcFirstName = "Prénom obligatoire (50 caractères maximum).";
        if (!email && !phone) errors.vcEmail = "Un email ou un téléphone est obligatoire.";
        if (email && (email.length > 100 || !/^[^\s@{}]+@[^\s@{}]+\.[^\s@{}]+$/.test(email))) errors.vcEmail = "Email invalide.";
        if (phone.length > 20) errors.vcPhoneNumber = "Maximum 20 caractères.";
        if (formData.password.length < 8 || new TextEncoder().encode(formData.password).length > 72) errors.password = "Minimum 8 caractères et maximum 72 octets.";
        if (formData.password !== formData.confirmPassword) errors.confirmPassword = "Mots de passe différents.";
        if (!formData.vcCompanyName.trim() || formData.vcCompanyName.trim().length > 60) errors.vcCompanyName = "Nom d'entreprise obligatoire (60 caractères maximum).";
        setFieldErrors(errors);
        return Object.keys(errors).length === 0;
    };

    const handleRegister = async (e) => {
        e.preventDefault();
        setError('');
        if (loading || !validateForm()) return;

        setLoading(true);
        try {
            const payload = {
                vcLastName: formData.vcLastName.trim(),
                vcFirstName: formData.vcFirstName.trim(),
                vcEmail: formData.vcEmail.trim().toLowerCase() || null,
                vcPhoneNumber: formData.vcPhoneNumber.trim() || null,
                vcCompanyName: formData.vcCompanyName.trim(),
                password: formData.password
            };
            const response = await authAPI.register(payload);
            if ((response?.data?.success ?? response?.success) === false) {
                setError(response?.data?.message || response?.message || "Inscription refusée.");
                return;
            }
            navigate('/register/success', {
                state: {
                    accountType: "Marchand", // Compatibilité de la page de succès uniquement
                    entrepriseNom: payload.vcCompanyName,
                    nom: `${payload.vcFirstName} ${payload.vcLastName}`
                }
            });
        } catch (err) {
            setError(err.response?.data?.message || "Erreur lors de l'inscription");
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="sd-register">

            <Container fluid className="p-0">
                <Row className="g-0 sd-register-layout">
                    {/* Panneau gauche : Design Premium */}
                    <Col lg={5} className="d-none d-lg-flex sd-register-hero mesh-gradient align-items-center justify-content-center text-white p-5 position-relative overflow-hidden">
                        {/* Bulles décoratives Glassmorphism */}
                        <div className="glass-bubble" style={{ width: '300px', height: '300px', top: '-50px', left: '-50px' }}></div>
                        <div className="glass-bubble" style={{ width: '200px', height: '200px', bottom: '10%', right: '5%' }}></div>
                        <div className="glass-bubble" style={{ width: '100px', height: '100px', top: '40%', right: '20%' }}></div>

                        <div className="z-1 position-relative" style={{ maxWidth: '450px' }}>
                            <div className="d-flex align-items-center mb-5">
                                <div className="bg-white bg-opacity-25 rounded-3 p-2 me-3 d-flex align-items-center justify-content-center" style={{ width: '56px', height: '56px' }}>
                                    <iconify-icon icon="solar:widget-5-bold-duotone" style={{ fontSize: '32px' }}></iconify-icon>
                                </div>
                                <h2 className="m-0 fw-bold tracking-wide">StockDash</h2>
                            </div>
                            <h1 className="display-6 fw-bold mb-4" style={{ lineHeight: '1.2' }}>Propulsez la gestion de votre établissement.</h1>
                            <p className="opacity-75 fs-5 lh-base">Suivez vos ventes, gérez vos stocks et pilotez vos équipes en temps réel sur une plateforme unique et sécurisée.</p>
                            
                            <div className="d-flex gap-3 mt-5 pt-4 border-top border-white border-opacity-25">
                                <div className="d-flex align-items-center">
                                    <iconify-icon icon="solar:check-circle-bold" className="me-2 text-success bg-white rounded-circle"></iconify-icon>
                                    <span className="small fw-semibold">Sécurisé</span>
                                </div>
                                <div className="d-flex align-items-center">
                                    <iconify-icon icon="solar:check-circle-bold" className="me-2 text-success bg-white rounded-circle"></iconify-icon>
                                    <span className="small fw-semibold">Multi-boutiques</span>
                                </div>
                            </div>
                        </div>
                    </Col>

                    {/* Panneau droit : Formulaire épuré */}
                    <Col lg={7} className="d-flex align-items-center justify-content-center sd-register-main p-3 p-md-5">
                        <div className="sd-register-card">
                            <div className="d-lg-none d-flex align-items-center gap-2 text-primary fw-bold mb-4"><iconify-icon icon="solar:widget-5-bold-duotone" style={{ fontSize: 28 }}></iconify-icon> StockDash</div>
                            <div className="animate__animated animate__fadeIn">
                                    <h3 className="fw-bold mb-4 text-dark" style={{ letterSpacing: '-0.5px' }}>Créer votre compte administrateur</h3>
                                    
                                    <p className="text-muted">Votre demande sera examinée par le Super Administrateur avant activation de votre compte.</p>
                                    {error && <Alert variant="danger" className="rounded-3">{error}</Alert>}
                                    
                                    <Form onSubmit={handleRegister} noValidate>
                                        {/* SECTION 1 : RESPONSABLE */}
                                        <div className="sd-register-section">
                                            <h6 className="text-primary text-uppercase small fw-bold mb-3 pb-2 border-bottom border-primary border-opacity-25">
                                                <iconify-icon icon="solar:user-id-bold" className="me-2 align-middle"></iconify-icon>Informations du Responsable
                                            </h6>
                                            <Row className="g-3">
                                                <Col md={6}>
                                                    <Form.Group controlId="registerLastName">
                                                        <Form.Label className="modern-label">Nom</Form.Label>
                                                        <Form.Control name="vcLastName" value={formData.vcLastName} onChange={handleChange} isInvalid={!!fieldErrors.vcLastName} required maxLength={50} className="modern-input" placeholder="Ex : BAH" autoComplete="family-name" />
                                                        <Form.Control.Feedback type="invalid">{fieldErrors.vcLastName}</Form.Control.Feedback>
                                                    </Form.Group>
                                                </Col>
                                                <Col md={6}>
                                                    <Form.Group controlId="registerFirstName">
                                                        <Form.Label className="modern-label">Prénom</Form.Label>
                                                        <Form.Control name="vcFirstName" value={formData.vcFirstName} onChange={handleChange} isInvalid={!!fieldErrors.vcFirstName} required maxLength={50} className="modern-input" placeholder="Ex : Mamadou" autoComplete="given-name" />
                                                        <Form.Control.Feedback type="invalid">{fieldErrors.vcFirstName}</Form.Control.Feedback>
                                                    </Form.Group>
                                                </Col>
                                                <Col md={6}>
                                                    <Form.Group controlId="registerPhone">
                                                        <Form.Label className="modern-label">Téléphone</Form.Label>
                                                        <Form.Control type="tel" name="vcPhoneNumber" value={formData.vcPhoneNumber} onChange={handleChange} isInvalid={!!fieldErrors.vcPhoneNumber} maxLength={20} className="modern-input" placeholder="+224 620 00 00 00" autoComplete="tel" />
                                                        <Form.Control.Feedback type="invalid">{fieldErrors.vcPhoneNumber}</Form.Control.Feedback>
                                                    </Form.Group>
                                                </Col>
                                                <Col md={6}>
                                                    <Form.Group controlId="registerEmail">
                                                        <Form.Label className="modern-label">Email</Form.Label>
                                                        <Form.Control type="email" name="vcEmail" value={formData.vcEmail} onChange={handleChange} isInvalid={!!fieldErrors.vcEmail} maxLength={100} className="modern-input" placeholder="vous@exemple.com" autoComplete="email" />
                                                        <Form.Control.Feedback type="invalid">{fieldErrors.vcEmail}</Form.Control.Feedback>
                                                    </Form.Group>
                                                </Col>
                                            </Row>
                                            <Form.Text>Un email ou un téléphone est obligatoire.</Form.Text>
                                        </div>

                                        {/* SECTION 2 : ETABLISSEMENT */}
                                        <div className="sd-register-section">
                                            <h6 className="text-primary text-uppercase small fw-bold mb-3 pb-2 border-bottom border-primary border-opacity-25">
                                                <iconify-icon icon="solar:shop-bold" className="me-2 align-middle"></iconify-icon>Détails de l'Établissement
                                            </h6>
                                            <Form.Group className="mb-3">
                                                <Form.Label className="modern-label">Nom de l'Etablissement</Form.Label>
                                                <Form.Control name="vcCompanyName" value={formData.vcCompanyName} onChange={handleChange} isInvalid={!!fieldErrors.vcCompanyName} required maxLength={60} className="modern-input" placeholder="Ex: Supermarché Le Bon Prix" />
                                                <Form.Control.Feedback type="invalid">{fieldErrors.vcCompanyName}</Form.Control.Feedback>
                                            </Form.Group>

                                        </div>

                                        {/* SECTION 3 : SECURITE */}
                                        <div className="sd-register-section">
                                            <h6 className="text-primary text-uppercase small fw-bold mb-3 pb-2 border-bottom border-primary border-opacity-25">
                                                <iconify-icon icon="solar:shield-keyhole-bold" className="me-2 align-middle"></iconify-icon>Sécurité du compte
                                            </h6>
                                            <Form.Group className="mb-3">
                                                <Form.Label className="modern-label d-flex justify-content-between align-items-center">
                                                    Mot de passe 
                                                    <Badge bg={passwordStrength.color} className="px-2 py-1 rounded-pill">{passwordStrength.label}</Badge>
                                                </Form.Label>
                                                <InputGroup>
                                                    <Form.Control type={showPassword ? "text" : "password"} id="sd-password" autoComplete="new-password" name="password" value={formData.password} onChange={handleChange} isInvalid={!!fieldErrors.password} required className="modern-input border-end-0" placeholder="••••••••" />
                                                    <Button type="button" aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"} variant="light" onClick={() => setShowPassword(!showPassword)} className="border border-start-0 modern-input" style={{ padding: '0 1rem' }}>
                                                        <iconify-icon icon={showPassword ? "solar:eye-broken" : "solar:eye-closed-broken"} className="text-muted fs-5"></iconify-icon>
                                                    </Button>
                                                </InputGroup>
                                                <Form.Control.Feedback type="invalid" className={fieldErrors.password ? "d-block" : "d-none"}>{fieldErrors.password}</Form.Control.Feedback>
                                                <ProgressBar now={passwordStrength.progress} variant={passwordStrength.color} className="mt-3 rounded-pill" style={{ height: '6px' }} />
                                            </Form.Group>
                                            
                                            <Form.Group>
                                                <Form.Label className="modern-label">Confirmer le mot de passe</Form.Label>
                                                <InputGroup>
                                                    <Form.Control type={showConfirmPassword ? "text" : "password"} id="sd-confirm" autoComplete="new-password" name="confirmPassword" value={formData.confirmPassword} onChange={handleChange} isInvalid={!!fieldErrors.confirmPassword} required className="modern-input border-end-0" placeholder="••••••••" />
                                                    <Button type="button" aria-label={showConfirmPassword ? "Masquer la confirmation" : "Afficher la confirmation"} variant="light" onClick={() => setShowConfirmPassword(!showConfirmPassword)} className="border border-start-0 modern-input" style={{ padding: '0 1rem' }}>
                                                        <iconify-icon icon={showConfirmPassword ? "solar:eye-broken" : "solar:eye-closed-broken"} className="text-muted fs-5"></iconify-icon>
                                                    </Button>
                                                </InputGroup>
                                                <Form.Control.Feedback type="invalid" className={fieldErrors.confirmPassword ? "d-block" : "d-none"}>{fieldErrors.confirmPassword}</Form.Control.Feedback>
                                            </Form.Group>
                                        </div>

                                        <Button variant="primary" type="submit" disabled={loading} className="w-100 btn-primary-gradient py-3 fs-5 mb-3">
                                            {loading ? <Spinner size="sm" className="me-2" /> : <iconify-icon icon="solar:user-plus-bold" className="me-2 fs-5 align-middle"></iconify-icon>}
                                            Envoyer ma demande
                                        </Button>
                                        <div className="text-center mt-3">
                                            <small className="text-muted">Votre compte sera activé après validation de votre demande.</small>
                                        </div>
                                    </Form>
                                    <div className="text-center mt-3">Déjà inscrit ? <a href="/login">Connectez-vous</a></div>
                                </div>
                        </div>
                    </Col>
                </Row>
            </Container>
        </div>
    );
};

export default Register;