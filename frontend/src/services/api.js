import axios from 'axios'

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
})

export const getOverviewMetrics = () =>
  api.get('/metrics')

export const getTransactionTypeMetrics = () =>
  api.get('/metrics/by-type')

export const getTransactionTrends = (days = 30) =>
  api.get(`/metrics/trends?days=${days}`)

export const getMonitoringSummary = () =>
  api.get('/monitoring/summary')

export const getRiskDistribution = () =>
  api.get('/monitoring/risk-distribution')

export const getTransactions = (params = {}) =>
  api.get('/transactions', { params })

export const getTransactionById = (id) =>
  api.get(`/transactions/${id}`)

export const predictTransaction = (transaction) =>
  api.post('/predict', transaction)

export const predictBatchTransactions = (transactions) =>
  api.post('/predict/batch', { transactions })

export default api
