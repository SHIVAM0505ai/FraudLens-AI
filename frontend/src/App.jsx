import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  Bell,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Database,
  LayoutDashboard,
  PlusCircle,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react'

import {
  ResponsiveContainer,
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
} from 'recharts'

import {
  getOverviewMetrics,
  getTransactionTypeMetrics,
  getTransactionTrends,
  getMonitoringSummary,
  getRiskDistribution,
  getTransactions,
} from './services/api'

import TransactionsPanel from './components/TransactionsPanel'
import PredictionPanel from './components/PredictionPanel'
import './App.css'

const COLORS = {
  HIGH: '#f87171',
  MEDIUM: '#fbbf24',
  LOW: '#34d399',
}

const currency = (value) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number(value || 0))

const number = (value) =>
  new Intl.NumberFormat('en-IN').format(Number(value || 0))

const percentage = (value) =>
  `${Number(value || 0).toFixed(2)}%`

function StatCard({ title, value, subtitle, icon: Icon, color }) {
  return (
    <article className="stat-card">
      <div className="stat-top">
        <span className="stat-label">{title}</span>
        <span className={`stat-icon ${color}`}>
          <Icon size={19} />
        </span>
      </div>

      <div className="stat-value">{value}</div>

      <div className="stat-bottom">
        <span className="stat-subtitle">{subtitle}</span>
      </div>
    </article>
  )
}

function Panel({ title, subtitle, children, action }) {
  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h3>{title}</h3>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

function EmptyState({ message }) {
  return (
    <div className="empty-state">
      <Database size={25} />
      <span>{message}</span>
    </div>
  )
}

function App() {
  const [overview, setOverview] = useState(null)
  const [monitoring, setMonitoring] = useState(null)
  const [risk, setRisk] = useState([])
  const [trends, setTrends] = useState([])
  const [types, setTypes] = useState([])
  const [transactions, setTransactions] = useState([])

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [lastUpdated, setLastUpdated] = useState(null)
  const [activeNav, setActiveNav] = useState('Overview')
  const [search, setSearch] = useState('')
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [apiStatus, setApiStatus] = useState('checking')

  const requestInProgress = useRef(false)
  const refreshPending = useRef(false)

  const loadDashboard = useCallback(async () => {
    // Queue another refresh instead of allowing overlapping API requests.
    if (requestInProgress.current) {
      refreshPending.current = true
      return
    }

    requestInProgress.current = true
    setLoading(true)

    try {
      const requests = await Promise.allSettled([
        getOverviewMetrics(),
        getMonitoringSummary(),
        getRiskDistribution(),
        getTransactionTrends(30),
        getTransactionTypeMetrics(),
        getTransactions({ limit: 10, offset: 0 }),
      ])

      const failed = requests.filter(
        (result) => result.status === 'rejected'
      )

      const getData = (index) =>
        requests[index].status === 'fulfilled'
          ? requests[index].value.data
          : null

      const overviewData = getData(0)
      const monitoringData = getData(1)
      const riskData = getData(2)
      const trendData = getData(3)
      const typeData = getData(4)
      const transactionData = getData(5)

      if (overviewData) setOverview(overviewData)
      if (monitoringData) setMonitoring(monitoringData.monitoring)
      if (riskData) setRisk(riskData.risk_distribution || [])
      if (trendData) setTrends(trendData.daily_trends || [])
      if (typeData) setTypes(typeData.transaction_types || [])

      if (transactionData) {
        const records =
          transactionData.transactions ||
          transactionData.records ||
          transactionData.items ||
          []

        setTransactions(Array.isArray(records) ? records : [])
      }

      if (requests[0].status === 'fulfilled') {
        setApiStatus('online')
      } else {
        setApiStatus(
          failed.length === requests.length ? 'offline' : 'degraded'
        )
      }

      if (failed.length === requests.length) {
        setError(
          'Unable to connect to the FraudLens API. Check that your backend server is running.'
        )
      } else if (failed.length > 0) {
        setError(
          `${failed.length} dashboard data source(s) could not be loaded. Previously available data is retained.`
        )
      } else {
        setError('')
      }

      setLastUpdated(new Date())
    } catch {
      setApiStatus('offline')
      setError(
        'An unexpected error occurred while loading dashboard data.'
      )
    } finally {
      setLoading(false)
      requestInProgress.current = false

      // Run one additional refresh if one was requested during the previous run.
      if (refreshPending.current) {
        refreshPending.current = false
        void loadDashboard()
      }
    }
  }, [])

  useEffect(() => {
    loadDashboard()

    const interval = setInterval(() => {
      loadDashboard()
    }, 30000)

    return () => clearInterval(interval)
  }, [loadDashboard])

  const total = overview?.total_transactions || 0
  const flagged = overview?.flagged_transactions || 0
  const notFlagged = overview?.not_flagged_transactions || 0

  const riskTotal = risk.reduce(
    (sum, item) =>
      sum + Number(item.total_transactions || 0),
    0
  )

  const chartRisk = risk.map((item) => ({
    name: item.risk_category,
    value: Number(item.total_transactions || 0),
    color: COLORS[item.risk_category] || '#64748b',
  }))

  const chartTrends = trends.map((item) => ({
    ...item,
    date: item.date
      ? new Date(`${item.date}T00:00:00`).toLocaleDateString(
          'en-IN',
          { day: 'numeric', month: 'short' }
        )
      : '',
  }))

  const filteredTransactions = transactions.filter((transaction) => {
    const query = search.trim().toLowerCase()

    if (!query) return true

    return [
      transaction.id,
      transaction.transaction_type,
      transaction.decision,
      transaction.model,
    ]
      .filter(Boolean)
      .some((value) =>
        String(value).toLowerCase().includes(query)
      )
  })

  const navItems = [
    { label: 'Overview', icon: LayoutDashboard },
    { label: 'Transactions', icon: Wallet },
    { label: 'Risk Monitoring', icon: ShieldAlert },
    { label: 'New Prediction', icon: PlusCircle },
  ]

  const statusLabel = {
    checking: 'Checking API',
    online: 'API connected',
    degraded: 'API partially available',
    offline: 'API unavailable',
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-logo">
            <Shield size={25} />
          </div>

          <div>
            <h1>FraudLens<span>AI</span></h1>
            <p>INTELLIGENCE PLATFORM</p>
          </div>
        </div>

        <div className="sidebar-section">
          <span className="sidebar-heading">WORKSPACE</span>

          {navItems.map(({ label, icon: Icon }) => (
            <button
              key={label}
              type="button"
              className={`nav-item ${
                activeNav === label ? 'active' : ''
              }`}
              onClick={() => {
                setActiveNav(label)
                setNotificationsOpen(false)
              }}
            >
              <Icon size={18} />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="sidebar-bottom">
          <div className="system-status">
            <span
              className="status-dot"
              style={{
                background:
                  apiStatus === 'online'
                    ? '#34d399'
                    : apiStatus === 'checking'
                      ? '#fbbf24'
                      : '#f87171',
              }}
            />

            <div>
              <strong>{statusLabel[apiStatus]}</strong>
              <small>Dashboard API status</small>
            </div>
          </div>

          <div className="sidebar-footer">
            <span className="footer-avatar">FL</span>
            <div>
              <strong>FraudLens Admin</strong>
              <small>Administrator</small>
            </div>
            <ChevronDown size={16} />
          </div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">
            <span>Workspace</span>
            <span>/</span>
            <strong>{activeNav}</strong>
          </div>

          <div className="topbar-actions">
            <span className="environment-tag">
              <span className="status-dot" />
              DEVELOPMENT
            </span>

            <button
              type="button"
              className="icon-button"
              title="Refresh dashboard"
              aria-label="Refresh dashboard"
              onClick={loadDashboard}
              disabled={loading}
            >
              <RefreshCw
                size={18}
                className={loading ? 'spin' : ''}
              />
            </button>

            <div style={{ position: 'relative' }}>
              <button
                type="button"
                className="icon-button"
                title="Notifications"
                aria-label="Notifications"
                aria-expanded={notificationsOpen}
                onClick={() =>
                  setNotificationsOpen((previous) => !previous)
                }
              >
                <Bell size={18} />
                {flagged > 0 && (
                  <span className="notification-count">
                    {flagged > 99 ? '99+' : flagged}
                  </span>
                )}
              </button>

              {notificationsOpen && (
                <div className="notification-panel">
                  <div className="notification-panel-header">
                    <strong>Notifications</strong>
                    <button
                      type="button"
                      onClick={() => setNotificationsOpen(false)}
                      aria-label="Close notifications"
                    >
                      <X size={16} />
                    </button>
                  </div>

                  <div className="notification-item">
                    <ShieldAlert size={19} />
                    <div>
                      <strong>Flagged transactions</strong>
                      <p>
                        {number(flagged)} recorded transactions require
                        investigation according to model decisions.
                      </p>
                    </div>
                  </div>

                  <div className="notification-item">
                    <Activity size={19} />
                    <div>
                      <strong>API status</strong>
                      <p>{statusLabel[apiStatus]}</p>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="notification-link"
                    onClick={() => {
                      setActiveNav('Transactions')
                      setNotificationsOpen(false)
                    }}
                  >
                    Open transaction intelligence
                  </button>
                </div>
              )}
            </div>

            <span className="top-avatar">FL</span>
          </div>
        </header>

        {activeNav === 'Transactions' ? (
          <div className="dashboard-container">
            <TransactionsPanel />
          </div>
        ) : activeNav === 'New Prediction' ? (
          <div className="dashboard-container">
            <PredictionPanel onPredictionSaved={loadDashboard} />
          </div>
        ) : activeNav === 'Risk Monitoring' ? (
          <div className="dashboard-container">
            <section className="welcome-section">
              <div>
                <div className="eyebrow">
                  <ShieldAlert size={14} />
                  RISK INTELLIGENCE
                </div>

                <h2>Risk Monitoring</h2>

                <p>
                  Review model-score distribution and monitor recorded
                  prediction activity.
                </p>
              </div>

              <div className="welcome-actions">
                <span className="live-indicator">
                  <span className="status-dot" />
                  LIVE DATA
                </span>

                <button
                  type="button"
                  className="primary-button"
                  onClick={loadDashboard}
                  disabled={loading}
                >
                  <RefreshCw size={16} />
                  Refresh data
                </button>
              </div>
            </section>

            {error && (
              <div className="error-banner">
                <AlertTriangle size={18} />
                <span>{error}</span>
              </div>
            )}

            <div className="section-heading">
              <div>
                <h3>Risk summary</h3>
                <p>Values retrieved from the monitoring API</p>
              </div>

              <span className="updated-time">
                {lastUpdated
                  ? `Updated ${lastUpdated.toLocaleTimeString()}`
                  : 'Waiting for data'}
              </span>
            </div>

            <section className="stats-grid">
              <StatCard
                title="Total predictions"
                value={number(monitoring?.total_predictions)}
                subtitle="Recorded model predictions"
                icon={Database}
                color="blue"
              />

              <StatCard
                title="Flagged"
                value={number(monitoring?.flagged_predictions)}
                subtitle="Require investigation"
                icon={ShieldAlert}
                color="red"
              />

              <StatCard
                title="Not flagged"
                value={number(monitoring?.not_flagged_predictions)}
                subtitle="Not flagged by model"
                icon={ShieldCheck}
                color="green"
              />

              <StatCard
                title="Flagged rate"
                value={percentage(monitoring?.flagged_rate_percent)}
                subtitle="Share of model decisions"
                icon={TrendingUp}
                color="orange"
              />
            </section>

            <div className="charts-grid">
              <Panel
                title="Risk distribution"
                subtitle="Recorded transactions by model-score category"
              >
                {riskTotal > 0 ? (
                  <div className="risk-chart-layout">
                    <div className="risk-donut">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={chartRisk}
                            dataKey="value"
                            nameKey="name"
                            innerRadius="68%"
                            outerRadius="92%"
                            paddingAngle={4}
                            stroke="none"
                          >
                            {chartRisk.map((entry) => (
                              <Cell
                                key={entry.name}
                                fill={entry.color}
                              />
                            ))}
                          </Pie>

                          <Tooltip />
                        </PieChart>
                      </ResponsiveContainer>

                      <div className="donut-center">
                        <strong>{number(riskTotal)}</strong>
                        <span>RECORDS</span>
                      </div>
                    </div>

                    <div className="risk-legend">
                      {chartRisk.map((item) => (
                        <div
                          className="risk-legend-item"
                          key={item.name}
                        >
                          <span
                            className="legend-dot"
                            style={{ background: item.color }}
                          />
                          <span>{item.name}</span>
                          <strong>{number(item.value)}</strong>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <EmptyState message="Risk distribution is not available yet." />
                )}
              </Panel>

              <Panel
                title="Model score monitoring"
                subtitle="Prediction score statistics"
                action={
                  <span className="monitoring-badge">
                    <span className="status-dot" />
                    API DATA
                  </span>
                }
              >
                {monitoring ? (
                  <div className="monitoring-list">
                    <div>
                      <span>Average score</span>
                      <strong>
                        {percentage(
                          monitoring.average_model_score_percent
                        )}
                      </strong>
                    </div>

                    <div>
                      <span>Highest score</span>
                      <strong>
                        {percentage(
                          monitoring.highest_model_score_percent
                        )}
                      </strong>
                    </div>

                    <div>
                      <span>Lowest score</span>
                      <strong>
                        {percentage(
                          monitoring.lowest_model_score_percent
                        )}
                      </strong>
                    </div>

                    <div>
                      <span>Flagged rate</span>
                      <strong>
                        {percentage(monitoring.flagged_rate_percent)}
                      </strong>
                    </div>
                  </div>
                ) : (
                  <EmptyState message="Monitoring statistics unavailable." />
                )}
              </Panel>
            </div>

            <div className="disclaimer">
              <AlertTriangle size={14} />
              <span>
                Risk categories are based on model scores, not confirmed
                fraud. Model scores are not calibrated real-world fraud
                probabilities. This platform uses synthetic PaySim data.
              </span>
            </div>
          </div>
        ) : (
          <div className="dashboard-container" id="overview">
            <section className="welcome-section">
              <div>
                <div className="eyebrow">
                  <Activity size={14} />
                  FRAUD DETECTION INTELLIGENCE
                </div>

                <h2>Security Overview</h2>

                <p>
                  Monitor transaction activity, model decisions and
                  financial risk from one central workspace.
                </p>
              </div>

              <div className="welcome-actions">
                <span className="live-indicator">
                  <span className="status-dot" />
                  LIVE DATA
                </span>

                <button
                  type="button"
                  className="primary-button"
                  onClick={loadDashboard}
                  disabled={loading}
                >
                  <RefreshCw size={16} />
                  Refresh data
                </button>
              </div>
            </section>

            {error && (
              <div className="error-banner">
                <AlertTriangle size={18} />
                <span>{error}</span>
              </div>
            )}

            <div className="section-heading">
              <div>
                <h3>Performance overview</h3>
                <p>Live statistics from your transaction database</p>
              </div>

              <span className="updated-time">
                {lastUpdated
                  ? `Updated ${lastUpdated.toLocaleTimeString()}`
                  : 'Waiting for data'}
              </span>
            </div>

            <section className="stats-grid">
              <StatCard
                title="Total transactions"
                value={loading && !overview ? '—' : number(total)}
                subtitle="Recorded transactions"
                icon={Database}
                color="blue"
              />

              <StatCard
                title="Flagged transactions"
                value={loading && !overview ? '—' : number(flagged)}
                subtitle="Require investigation"
                icon={ShieldAlert}
                color="red"
              />

              <StatCard
                title="Not flagged"
                value={loading && !overview ? '—' : number(notFlagged)}
                subtitle="Not flagged by model"
                icon={ShieldCheck}
                color="green"
              />

              <StatCard
                title="Flagged rate"
                value={
                  loading && !overview
                    ? '—'
                    : percentage(overview?.flagged_percentage)
                }
                subtitle="Share of model decisions"
                icon={TrendingUp}
                color="orange"
              />
            </section>

            <section className="stats-grid secondary-stats">
              <StatCard
                title="Transaction volume"
                value={
                  loading && !overview
                    ? '—'
                    : currency(overview?.total_transaction_amount)
                }
                subtitle="Total recorded amount"
                icon={Wallet}
                color="blue"
              />

              <StatCard
                title="Average model score"
                value={
                  loading && !overview
                    ? '—'
                    : percentage(
                        overview?.average_model_score_percent
                      )
                }
                subtitle="Average prediction score"
                icon={Activity}
                color="purple"
              />

              <StatCard
                title="High risk"
                value={number(
                  risk.find(
                    (item) => item.risk_category === 'HIGH'
                  )?.total_transactions || 0
                )}
                subtitle="Scores at decision threshold"
                icon={AlertTriangle}
                color="red"
              />

              <StatCard
                title="Total predictions"
                value={number(monitoring?.total_predictions)}
                subtitle="Processed by the model"
                icon={CheckCircle2}
                color="green"
              />
            </section>

            <div className="charts-grid">
              <Panel
                title="Transaction activity"
                subtitle="Daily transaction volume over the last 30 days"
                action={
                  <span className="chart-period">LAST 30 DAYS</span>
                }
              >
                {chartTrends.length > 0 ? (
                  <div className="chart-area">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={chartTrends}>
                        <defs>
                          <linearGradient
                            id="transactionGradient"
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="1"
                          >
                            <stop
                              offset="0%"
                              stopColor="#60a5fa"
                              stopOpacity={0.3}
                            />
                            <stop
                              offset="95%"
                              stopColor="#60a5fa"
                              stopOpacity={0}
                            />
                          </linearGradient>
                        </defs>

                        <CartesianGrid
                          stroke="#253044"
                          strokeDasharray="4 4"
                          vertical={false}
                        />

                        <XAxis
                          dataKey="date"
                          stroke="#8190a7"
                          tickLine={false}
                          axisLine={false}
                        />

                        <YAxis
                          stroke="#8190a7"
                          tickLine={false}
                          axisLine={false}
                          allowDecimals={false}
                        />

                        <Tooltip
                          contentStyle={{
                            background: '#111b2d',
                            border: '1px solid #29364b',
                            borderRadius: '10px',
                            color: '#fff',
                          }}
                        />

                        <Area
                          type="monotone"
                          dataKey="total_transactions"
                          name="Transactions"
                          stroke="#60a5fa"
                          strokeWidth={2.5}
                          fill="url(#transactionGradient)"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <EmptyState message="No daily transaction activity available yet." />
                )}
              </Panel>

              <Panel
                title="Risk distribution"
                subtitle="Transactions grouped by model-score category"
                action={
                  <span className="chart-period">ALL RECORDS</span>
                }
              >
                {riskTotal > 0 ? (
                  <div className="risk-chart-layout">
                    <div className="risk-donut">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={chartRisk}
                            dataKey="value"
                            nameKey="name"
                            innerRadius="68%"
                            outerRadius="92%"
                            paddingAngle={4}
                            stroke="none"
                          >
                            {chartRisk.map((entry) => (
                              <Cell
                                key={entry.name}
                                fill={entry.color}
                              />
                            ))}
                          </Pie>

                          <Tooltip
                            contentStyle={{
                              background: '#111b2d',
                              border: '1px solid #29364b',
                              borderRadius: '10px',
                              color: '#fff',
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>

                      <div className="donut-center">
                        <strong>{number(riskTotal)}</strong>
                        <span>RECORDS</span>
                      </div>
                    </div>

                    <div className="risk-legend">
                      {chartRisk.map((item) => (
                        <div
                          className="risk-legend-item"
                          key={item.name}
                        >
                          <span
                            className="legend-dot"
                            style={{ background: item.color }}
                          />
                          <span>{item.name}</span>
                          <strong>{number(item.value)}</strong>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <EmptyState message="Risk distribution will appear when predictions are recorded." />
                )}
              </Panel>
            </div>

            <div className="bottom-grid">
              <Panel
                title="Transaction types"
                subtitle="Recorded transactions by category"
              >
                {types.length > 0 ? (
                  <div className="type-chart">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={types}
                        margin={{
                          top: 5,
                          right: 5,
                          left: -20,
                          bottom: 5,
                        }}
                      >
                        <CartesianGrid
                          stroke="#253044"
                          strokeDasharray="4 4"
                          vertical={false}
                        />

                        <XAxis
                          dataKey="transaction_type"
                          stroke="#8190a7"
                          tickLine={false}
                          axisLine={false}
                        />

                        <YAxis
                          stroke="#8190a7"
                          tickLine={false}
                          axisLine={false}
                          allowDecimals={false}
                        />

                        <Tooltip
                          contentStyle={{
                            background: '#111b2d',
                            border: '1px solid #29364b',
                            borderRadius: '10px',
                            color: '#fff',
                          }}
                        />

                        <Bar
                          dataKey="total_transactions"
                          name="Transactions"
                          fill="#818cf8"
                          radius={[5, 5, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <EmptyState message="No transaction type statistics available." />
                )}
              </Panel>

              <Panel
                title="Model monitoring"
                subtitle="Current prediction score statistics"
                action={
                  <span className="monitoring-badge">
                    <span className="status-dot" />
                    API DATA
                  </span>
                }
              >
                {monitoring ? (
                  <div className="monitoring-list">
                    <div>
                      <span>Average score</span>
                      <strong>
                        {percentage(
                          monitoring.average_model_score_percent
                        )}
                      </strong>
                    </div>

                    <div>
                      <span>Highest score</span>
                      <strong>
                        {percentage(
                          monitoring.highest_model_score_percent
                        )}
                      </strong>
                    </div>

                    <div>
                      <span>Lowest score</span>
                      <strong>
                        {percentage(
                          monitoring.lowest_model_score_percent
                        )}
                      </strong>
                    </div>

                    <div>
                      <span>Flagged rate</span>
                      <strong>
                        {percentage(monitoring.flagged_rate_percent)}
                      </strong>
                    </div>
                  </div>
                ) : (
                  <EmptyState message="Monitoring statistics unavailable." />
                )}
              </Panel>
            </div>

            <Panel
              title="Recent transactions"
              subtitle="Latest records saved in your transaction database"
              action={
                <button
                  type="button"
                  className="record-count"
                  onClick={() => setActiveNav('Transactions')}
                >
                  VIEW ALL TRANSACTIONS
                </button>
              }
            >
              <div className="table-toolbar">
                <div className="search-box">
                  <Search size={16} />

                  <input
                    type="text"
                    placeholder="Search loaded recent records..."
                    value={search}
                    onChange={(event) =>
                      setSearch(event.target.value)
                    }
                  />
                </div>
              </div>

              <div className="table-scroll">
                <table className="transactions-table">
                  <thead>
                    <tr>
                      <th>TRANSACTION ID</th>
                      <th>TYPE</th>
                      <th>AMOUNT</th>
                      <th>MODEL SCORE</th>
                      <th>DECISION</th>
                      <th>DATE</th>
                    </tr>
                  </thead>

                  <tbody>
                    {filteredTransactions.map((transaction) => (
                      <tr key={transaction.id}>
                        <td className="transaction-id">
                          #{transaction.id}
                        </td>

                        <td>{transaction.transaction_type}</td>

                        <td>{currency(transaction.amount)}</td>

                        <td>
                          <span className="score-value">
                            {percentage(
                              Number(transaction.fraud_score) * 100
                            )}
                          </span>
                        </td>

                        <td>
                          <span
                            className={`decision-badge ${
                              transaction.prediction
                                ? 'flagged'
                                : 'not-flagged'
                            }`}
                          >
                            {transaction.prediction ? (
                              <ShieldAlert size={13} />
                            ) : (
                              <ShieldCheck size={13} />
                            )}

                            {transaction.decision}
                          </span>
                        </td>

                        <td>
                          {transaction.created_at
                            ? new Date(
                                transaction.created_at
                              ).toLocaleDateString('en-IN')
                            : '—'}
                        </td>
                      </tr>
                    ))}

                    {!loading &&
                      filteredTransactions.length === 0 && (
                        <tr>
                          <td colSpan="6" className="table-empty">
                            No transactions found in the loaded records.
                          </td>
                        </tr>
                      )}
                  </tbody>
                </table>
              </div>
            </Panel>

            <footer className="dashboard-footer">
              <span>
                © 2026 FraudLens AI. Intelligent Fraud Detection Platform.
              </span>

              <span>
                <Database size={13} />
                Dataset: Synthetic PaySim
              </span>

              <span>
                <Clock3 size={13} />
                {lastUpdated
                  ? `Last sync: ${lastUpdated.toLocaleTimeString()}`
                  : 'Not synced'}
              </span>
            </footer>

            <div className="disclaimer">
              <AlertTriangle size={14} />

              <span>
                Model scores are not calibrated real-world fraud
                probabilities. Flagged transactions require investigation
                and are not confirmed fraud cases. This platform currently
                uses synthetic PaySim data.
              </span>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}

export default App
