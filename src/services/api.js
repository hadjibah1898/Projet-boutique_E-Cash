
/**
 * @file api.js
 * @description Configuration des appels API avec Axios.
 */

import axios from 'axios';
import { toast } from 'react-toastify';

let API_URL = process.env.REACT_APP_API_URL || 'http://localhost:3003/api/';

if (!API_URL.startsWith('http://') && !API_URL.startsWith('https://')) {
  if (
    API_URL.startsWith('localhost') ||
    API_URL.match(/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/)
  ) {
    API_URL = `http://${API_URL}`;
  }
}

if (
  typeof window !== 'undefined' &&
  window.location &&
  window.location.hostname
) {
  const hostname = window.location.hostname;

  if (hostname && hostname !== 'localhost' && hostname !== '127.0.0.1') {
    if (API_URL.includes('localhost')) {
      API_URL = API_URL.replace('localhost', hostname);
    } else if (API_URL.includes('127.0.0.1')) {
      API_URL = API_URL.replace('127.0.0.1', hostname);
    }
  }
}

const api = axios.create({
  baseURL: API_URL,
  headers: { 'Content-Type': 'application/json' },
  withCredentials: true
});

const isPublicAuth = (url = "") => /^\/?auth\/(login|register|forgot-password|reset-password)\/?$/.test(url.split("?")[0]);

const clearAuthSession = () => {
  const items = [
    'token',
    'userRole',
    'userName',
    'userId',
    'boutiqueId',
    'companyId',
    'storeId',
    'roleCode',
    'mustChangePassword'
  ];

  items.forEach(item => localStorage.removeItem(item));
  window.location.href = '/login';
};

api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');

    if (token && !isPublicAuth(config.url)) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    return config;
  },
  (error) => Promise.reject(error)
);

api.interceptors.response.use(
  (response) => {
    if (response.data && response.data.success === true) {
      return response.data.data ?? response.data;
    }

    return response;
  },
  (error) => {
    if (error.response && error.response.status === 401) {
      const path = window.location.pathname;

      if (!isPublicAuth(error.config?.url) && path !== '/login' && path !== '/register') {
        clearAuthSession();
      }
    } else {
      const message =
        error.response?.data?.message ||
        error.message ||
        'Une erreur est survenue';

      toast.error(message);
    }

    return Promise.reject(error);
  }
);

const extractList = (response) => {
  const list = [response, response?.data, response?.data?.data].find(Array.isArray);
  if (!list) throw new Error('Format de liste API invalide.');
  return list;
};

const mapSqlRole = (code) => {
  const roles = {
    ADMIN: 'Admin',
    MANAGER: 'Gérant',
    CASHIER: 'Caissier',
    CAISSIER: 'Caissier',
    SUPER_ADMIN: 'SuperAdmin'
  };

  return roles[code] || code;
};

export const authAPI = {
  login: async (email, password) => {
    const d = await api.post('auth/login', {
      identifier: email,
      password
    });

    if (!d?.token || !d?.user?.userId) throw new Error('Réponse de connexion invalide.');
    const u = d.user;
    const roleCode = u.roleCode === 'CAISSIER' ? 'CASHIER' : u.roleCode;
    if (!['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'CASHIER'].includes(roleCode)) {
      throw new Error('Rôle de connexion invalide.');
    }
    const companyId = roleCode === 'SUPER_ADMIN' ? null : u.companyId;
    const storeId = roleCode === 'SUPER_ADMIN' ? null : u.storeId;
    if (roleCode !== 'SUPER_ADMIN' && !companyId) {
      throw new Error('Contexte entreprise manquant.');
    }
    if (['MANAGER', 'CASHIER'].includes(roleCode) && !storeId) {
      throw new Error('Contexte boutique manquant.');
    }
    ['companyId', 'storeId', 'boutiqueId', 'roleCode', 'mustChangePassword']
      .forEach(key => localStorage.removeItem(key));
    if (companyId != null) localStorage.setItem('companyId', String(companyId));
    if (storeId != null) {
      localStorage.setItem('storeId', String(storeId));
      localStorage.setItem('boutiqueId', String(storeId));
    }
    localStorage.setItem('roleCode', roleCode);

    return {
      data: {
        token: d?.token,
        user: {
          userId: u.userId,
          vcLastName: u.vcLastName,
          vcFirstName: u.vcFirstName,
          roleCode,
          companyId,
          storeId,
          roleId: u.roleId,
          estEditeur: u.estEditeur === true,
          vcEmail: u.vcEmail,
          vcPhoneNumber: u.vcPhoneNumber
        },
        companies: d?.companies || [],
        stores: d?.stores || [],
        globalRole: d.globalRole ?? null,
        permissions: d.permissions ?? [],
        capabilities: d.capabilities ?? {},
        mustChangePassword: d?.mustChangePassword === true
      }
    };
  },

  register: (data) => api.post('auth/register', data),
  getCurrentUser: () => api.get('auth/me'),

  getUsers: async (params) => {
    const response = await api.get('auth/users', { params });

    const list = extractList(response);

    return list.map(u => ({
      ...u,
      roleCode: (u.roleCode || u.role) === 'CAISSIER' ? 'CASHIER' : (u.roleCode || u.role),
      role: mapSqlRole(u.roleCode || u.role)
    }));
  },

  getDeletedUsers: () => api.get('auth/users/deleted'),
  createManager: (data) => api.post('auth/create-manager', data),
  createCashier: (data) => api.post('auth/create-cashier', data),
  updateManager: (id, data) => api.put(`auth/users/${id}`, data),
  deleteManager: (id) => api.put(`users/${id}/active`, { btIsActive: false }),
  restoreManager: (id) => api.put(`users/${id}/active`, { btIsActive: true }),
  forceDeleteManager: () => Promise.reject(new Error('La suppression définitive est interdite.')),
  changePassword: ({ currentPassword, oldPassword, newPassword, confirmPassword } = {}) =>
    api.put('users/me', { currentPassword: currentPassword ?? oldPassword, newPassword, confirmPassword }),
  validateUser: (id) => api.put(`auth/users/${id}/validate`),
  rejectUser: (id) => api.put(`auth/users/${id}/reject`),

  getPendingAdminRegistrations: async () => {
    const response = await api.get('auth/admin-registrations/pending');

    return extractList(response);
  },

  processAdminRegistration: (
    id,
    { isApproved, vcRejectionReason, rejectionReason } = {}
  ) => {
    const reason = String(rejectionReason ?? vcRejectionReason ?? '').trim();
    if (typeof isApproved !== 'boolean') return Promise.reject(new Error('Décision invalide.'));
    if (!isApproved && (!reason || reason.length > 250)) return Promise.reject(new Error('Motif obligatoire (250 caractères maximum).'));
    return api.put(`auth/admin-registrations/${id}/process`, {
      isApproved,
      ...(!isApproved ? { rejectionReason: reason } : {})
    });
  },

  resetPassword: (data) => api.post('auth/reset-password', data),
  forgotPassword: (email) => api.post('auth/forgot-password', { email }),
  updateProfile: (data) => api.put('users/me', data),

  getNotifications: async () => {
    const response = await api.get('auth/notifications');

    return Array.isArray(response.data)
      ? response.data
      : (response.data?.data || []);
  },

  markNotificationRead: (id) => api.put(`auth/notifications/${id}/read`),
  markAllNotificationsRead: () => api.put('auth/notifications/read-all'),

  getAllNotifications: async () => {
    const response = await api.get('auth/all-notifications');

    return Array.isArray(response.data)
      ? response.data
      : (response.data?.data || []);
  }
};

/**
 * API DES BOUTIQUES
 *
 * La désactivation et la réactivation utilisent PATCH.
 * Aucune suppression physique n'est demandée ici.
 */
export const companyAPI = {
  getAll: async (params) => extractList(await api.get('companies', { params })),
  // Supervision du parc : SUPER_ADMIN uniquement (controle serveur).
  getParc: async (active = null) => {
    if (active !== null && typeof active !== 'boolean') {
      throw new Error('Le filtre active doit etre un booleen.');
    }
    const params = active === null ? {} : { active };
    return extractList(await api.get('companies/parc', { params }));
  },
  getParcById: async (id) => {
    const valid = typeof id === 'number' ||
      (typeof id === 'string' && /^\d+$/.test(id));
    const companyId = Number(id);
    if (!valid || !Number.isSafeInteger(companyId) || companyId <= 0 || companyId > 2147483647) {
      throw new Error('Identifiant entreprise invalide.');
    }
    const company = await api.get(`companies/parc/${companyId}`);
    if (!company || typeof company !== 'object' || Array.isArray(company) || Number(company.companyId) !== companyId) {
      throw new Error('Format de fiche entreprise invalide.');
    }
    return company;
  },
  getMine: () => api.get('companies/mine'),
  getById: (id) => api.get(`companies/${id}`),
  update: (id, data) => api.put(`companies/${id}`, data),
  setActive: (id, btEnabled) => {
    if (typeof btEnabled !== 'boolean') return Promise.reject(new Error('Statut invalide.'));
    return api.patch(`companies/${id}/status`, { btEnabled });
  }
};
export const companiesAPI = companyAPI;

export const boutiqueAPI = {
  getAll: () => api.get('boutiques'),

  create: (data) => api.post('boutiques', data),

  update: (id, data) => api.put(`boutiques/${id}`, data),

  getDetailsForServeur: (id) => api.get(`boutiques/${id}`),

  // Désactivation logique : btEnabled = 0 (aucune suppression de données)
  deactivate: (id) =>
    api.patch(`stores/${id}/deactivate`),

  // Réactivation logique : btEnabled = 1 (aucune suppression de données)
  activate: (id) =>
    api.patch(`stores/${id}/activate`),

  syncCodes: () => api.post('boutiques/sync-codes')
};

// Référentiels V3 : les clés et les codes sont fournis par le serveur.
export const refAPI = {
  listRefs: () => api.get('refs'),
  getAll: (refKey) => api.get(`refs/${encodeURIComponent(refKey)}`),
  getByCode: (refKey, code) => api.get(`refs/${encodeURIComponent(refKey)}/code/${encodeURIComponent(code)}`)
};

// M09 - Produits et catégories V3
export const productAPI = {
  listCategories: (boutiqueId, btActif = null) => api.get('products/categories', { params: { boutiqueId, btActif } }),
  createCategory: (boutiqueId, data) => api.post('products/categories', { boutiqueId, vcNomCategorie: data.vcNomCategorie, vcDescription: data.vcDescription }),
  updateCategory: (id, boutiqueId, data) => api.put(`products/categories/${id}`, { boutiqueId, vcNomCategorie: data.vcNomCategorie, vcDescription: data.vcDescription }),
  updateCategoryStatus: (id, boutiqueId, btActif) => api.patch(`products/categories/${id}/status`, { boutiqueId, btActif }),
  getAll: (boutiqueId, filters = {}) => api.get('products', { params: { limit: 0, ...filters, boutiqueId } }),
  getById: (id, boutiqueId) => api.get(`products/${id}`, { params: { boutiqueId } }),
  create: (boutiqueId, data) => api.post('products', { boutiqueId, ...pickProductFields(data), dcQuantiteInitiale: data.dcQuantiteInitiale, dcCoutInitial: data.dcCoutInitial, dtPeremptionInitiale: data.dtPeremptionInitiale, lotsJson: data.lotsJson }),
  update: (id, boutiqueId, data) => api.put(`products/${id}`, { boutiqueId, ...pickProductFields(data) }),
  updateStatus: (id, boutiqueId, btActif) => api.patch(`products/${id}/status`, { boutiqueId, btActif }),
  deactivate: (id, boutiqueId) => api.delete(`products/${id}`, { params: { boutiqueId } }),
  reactivate: (id, boutiqueId) => api.post(`products/${id}/reactivate`, { boutiqueId }),
  initializeStock: (id, boutiqueId, data) => api.post(`products/${id}/initial-stock`, { boutiqueId, dcQuantite: data.dcQuantite, dcPrixAchatUnitaire: data.dcPrixAchatUnitaire, dtPeremption: data.dtPeremption, lotsJson: data.lotsJson }),
  getLots: (id, boutiqueId, btActif = null) => api.get(`products/${id}/lots`, { params: { boutiqueId, btActif } }),
  getStock: (boutiqueId, filters = {}) => api.get(`products/stock/${boutiqueId}`, { params: filters }),
  getLowStock: boutiqueId => api.get(`products/stock/${boutiqueId}/low`),
  search: (boutiqueId, q, limit = 50) => api.get('products/search', { params: { boutiqueId, q, limit } }),
  findByBarcode: (boutiqueId, barcode) => api.get(`products/barcode/${encodeURIComponent(barcode)}`, { params: { boutiqueId } })
};

function pickProductFields(data) {
  const keys = ['categorieProduitId', 'vcCodeProduit', 'vcNomProduit', 'vcDescription', 'vcCodeBarre', 'vcUrlImage', 'dcPrixVente', 'dcSeuilAlerteDefaut', 'uniteMesureId'];
  return Object.fromEntries(keys.map(key => [key, data[key]]));
}

export const articleAPI = {
  getAll: (params) => api.get('articles', { params }),
  create: (data) => api.post('articles', data),
  update: (id, data) => api.put(`articles/${id}`, data),

  // Lots : les dates de péremption sont propres à chaque lot.
  getProductLots: (productId, storeId) =>
    api.get(`articles/${productId}/lots`, { params: { storeId } }),

  updateLotExpiration: (productId, stockLotId, storeId, dtExpirationAt) =>
    api.put(`articles/${productId}/lots/${stockLotId}/expiration`, {
      storeId,
      dtExpirationAt
    }),

  delete: (id) => api.delete(`articles/${id}`),
  transferStock: (data) => api.post('articles/transfer', data),
  restock: (data) => api.post('articles/restock', data),
  demanderRemise: (id, data) =>
    api.post(`articles/${id}/demander-remise`, data),
  applyAutoPromo: (data) => api.post('articles/auto-promo', data),
  updateMany: (data) => api.put('articles/update-many', data),

  getAdjustments: (params) =>
    api.get('articles/adjustments', { params }),

  createAdjustment: (data) =>
    api.post('articles/adjustments', data),

  validateAdjustment: (id, data) =>
    api.put(`articles/adjustments/${id}/validate`, data),

  corrigerTransfert: (id, data) =>
    api.put(`articles/transfer/${id}/correct`, data),

  annulerTransfert: (id) =>
    api.post(`articles/transfer/${id}/cancel`)
};

// Aucun cache partagé entre entreprises.
export const fournisseurAPI = {
  getAll: (params) => api.get('fournisseurs', { params }),

  create: (data) => api.post('fournisseurs', data),
  update: (id, data) => api.put(`fournisseurs/${id}`, data),
  delete: (id) => api.delete(`fournisseurs/${id}`),
  getProducts: (id) => api.get(`fournisseurs/${id}/products`),
  approvisionner: (data) => api.post('articles/approvisionner', data)
};

export const venteAPI = {
  create: (data) => api.post('ventes', data),
  getHistorique: (params) => api.get('ventes/historique', { params }),
  cancel: (id) => api.post(`ventes/${id}/cancel`),
  getLogs: () => api.get('ventes/logs'),
  getPendingSales: () => api.get('ventes/pending'),
  validateRemise: (id) => api.post(`ventes/${id}/validate-remise`),
  rejectRemise: (id) => api.post(`ventes/${id}/reject-remise`),
  genererTicket: (id) => api.get(`ventes/${id}/ticket`),

  updateGroupStatus: (orderGroupId, data) =>
    api.patch(`ventes/group/${orderGroupId}/status`, data),

  updateStatus: (id, data) =>
    api.patch(`ventes/${id}/status`, data),

  telechargerTicket: (filename) =>
    api.get(`ventes/ticket/download/${filename}`, {
      responseType: 'blob'
    })
};

export const clientAPI = {
  getAll: (params) => api.get('clients', { params }),
  create: (data) => api.post('clients', data),
  update: (id, data) => api.put(`clients/${id}`, data),
  delete: (id) => api.delete(`clients/${id}`),
  payDette: (id, data) => api.post(`clients/${id}/pay-dette`, data),
  getDebts: () => api.get('clients/debts'),
  getDebtHistory: () => api.get('clients/debt-history'),
  getDebtHistoryForClient: (id) =>
    api.get(`clients/${id}/debt-history`),
  getDebtEvolution: () => api.get('clients/debt-evolution'),
  payerCommission: (data) => api.post('clients/pay-commission', data),
  sendReceiptEmail: (paymentId) =>
    api.post(`clients/payment/${paymentId}/send-email`),
  getCrmAnalytics: () => api.get('clients/crm/analytics'),
  getCrmQuartiers: () => api.get('clients/crm/quartiers'),
  getCrmSettings: () => api.get('clients/crm/settings'),
  updateCrmSettings: (data) => api.put('clients/crm/settings', data),
  getSegmentationSettings: () =>
    api.get('clients/crm/segmentation-settings'),
  updateSegmentationSettings: (data) =>
    api.put('clients/crm/segmentation-settings', data),
  relancerClient: (id, data) =>
    api.post(`clients/${id}/relance`, data)
};

export const caisseAPI = {
  getStatut: () => api.get('cash/status/mine'),
  ouvrir: (data) => api.post('cash/sessions/open', data),
  fermer: (data) => api.post('cash/sessions/close', data),
  creerDepense: (data) => api.post('cash/expenses', data),
  getMesDepenses: () => api.get('cash/expenses/me'),
  getMesRapports: (params) => api.get('cash/reports/me', { params }),
  listerRapports: (params) => api.get('cash/reports', { params }),
  getReportDetails: (id) => api.get(`cash/reports-detail/${id}`),
  validerRapport: (id, data) =>
    api.post(`cash/reports/${id}/approve`, data),
  rejeterRapport: (id, data) =>
    api.post(`cash/reports/${id}/reject`, data),
  getCaisseAdmin: () => api.get('cash/admin'),
  getStatistiquesSession: () =>
    api.get('cash/sessions/stats/mine'),
  corrigerRapport: (data) => api.put('cash/correction', data),
  getVentesHistorique: (params) =>
    api.get('ventes/historique', { params }),
  getDettesHistorique: () => api.get('clients/debt-history'),
  listerRapportsCaissiers: (params) =>
    api.get('cash/reports/caissiers', { params }),
  validerRapportCaissier: (id, data) =>
    api.post(`cash/reports/caissiers/${id}/approve`, data),
  rejeterRapportCaissier: (id, data) =>
    api.post(`cash/reports/caissiers/${id}/reject`, data),
  getRapportCaissierDetails: (id) =>
    api.get(`cash/reports/caissiers/${id}/details`),
  getTreasuryAccounts: () => api.get('cash/treasury-accounts')
};

export const mouvementAPI = {
  getAll: (params) => api.get('mouvements', { params }),
  cancel: (id) => api.post(`mouvements/${id}/cancel`),
  relancerGerant: (id) =>
    api.post(`articles/transfer/${id}/remind`),
  confirmerReception: (id, data) =>
    api.post(`stock/transfers/${id}/receive`, data)
};

export const dashboardAPI = {
  getStats: (params) => api.get('dashboard/stats', { params }),
  getGerantSummary: () => api.get('dashboard/gerant-summary'),
  getSuperAdminStats: () => api.get('dashboard/superadmin')
};

export const auditAPI = {
  getLogs: (params) => api.get('audit', { params })
};

export const userAPI = {
  getAll: (params) => authAPI.getUsers(params),
  getById: (id) => api.get(`users/${id}`),
  updateMe: (data) => api.put('users/me', data),
  setActive: (id, btIsActive) => api.put(`users/${id}/active`, { btIsActive })
};

export const cacheAPI = {
  flushBoutiqueCache: () => api.delete('cache/boutiques')
};

export default api;
