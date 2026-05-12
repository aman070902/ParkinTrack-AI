CREATE TABLE IF NOT EXISTS patients (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(150) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  age INT,
  severity_stage INT CHECK (severity_stage BETWEEN 1 AND 5),
  diagnosis_year INT,
  medications JSONB DEFAULT '[]',
  main_symptoms JSONB DEFAULT '[]',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS symptom_logs (
  id SERIAL PRIMARY KEY,
  patient_id INT REFERENCES patients(id) ON DELETE CASCADE,
  tremor_score NUMERIC,
  stiffness_score NUMERIC,
  movement_score NUMERIC,
  balance_score NUMERIC,
  sleep_score NUMERIC,
  medication_taken BOOLEAN DEFAULT false,
  medication_time TIMESTAMP NULL,
  webcam_score NUMERIC,
  risk_score NUMERIC,
  notes TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS risk_predictions (
  id SERIAL PRIMARY KEY,
  patient_id INT REFERENCES patients(id) ON DELETE CASCADE,
  risk_percentage NUMERIC,
  risk_level VARCHAR(30),
  expected_severity NUMERIC,
  confidence NUMERIC,
  hours_until_window NUMERIC,
  prediction_window_start TIMESTAMP,
  prediction_window_end TIMESTAMP,
  reason TEXT,
  explanation TEXT,
  recommended_actions JSONB DEFAULT '[]',
  source VARCHAR(50) DEFAULT 'mock_agent',
  status VARCHAR(30) DEFAULT 'active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE risk_predictions
  ADD COLUMN IF NOT EXISTS expected_severity NUMERIC,
  ADD COLUMN IF NOT EXISTS confidence NUMERIC,
  ADD COLUMN IF NOT EXISTS hours_until_window NUMERIC,
  ADD COLUMN IF NOT EXISTS reason TEXT,
  ADD COLUMN IF NOT EXISTS source VARCHAR(50) DEFAULT 'mock_agent',
  ADD COLUMN IF NOT EXISTS status VARCHAR(30) DEFAULT 'active';

CREATE TABLE IF NOT EXISTS prediction_alerts (
  id SERIAL PRIMARY KEY,
  prediction_id INT REFERENCES risk_predictions(id) ON DELETE CASCADE,
  patient_id INT REFERENCES patients(id) ON DELETE CASCADE,
  alert_time TIMESTAMP NOT NULL,
  minutes_until_window INT,
  message TEXT,
  medication_context TEXT,
  status VARCHAR(30) DEFAULT 'pending',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE prediction_alerts
  ADD COLUMN IF NOT EXISTS acknowledged_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS symptom_check_completed_at TIMESTAMP;

CREATE TABLE IF NOT EXISTS prediction_outcomes (
  id SERIAL PRIMARY KEY,
  prediction_id INT REFERENCES risk_predictions(id) ON DELETE CASCADE,
  patient_id INT REFERENCES patients(id) ON DELETE CASCADE,
  happened BOOLEAN,
  actual_severity NUMERIC,
  notes TEXT,
  confirmed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS medications (
  id SERIAL PRIMARY KEY,
  patient_id INT REFERENCES patients(id) ON DELETE CASCADE,
  name VARCHAR(150) NOT NULL,
  dosage VARCHAR(100) NOT NULL,
  instructions TEXT,
  schedule_times JSONB DEFAULT '[]',
  active BOOLEAN DEFAULT true,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS dose_logs (
  id SERIAL PRIMARY KEY,
  patient_id INT REFERENCES patients(id) ON DELETE CASCADE,
  medication_id INT REFERENCES medications(id) ON DELETE CASCADE,
  scheduled_date DATE NOT NULL,
  scheduled_time VARCHAR(10) NOT NULL,
  status VARCHAR(30) DEFAULT 'taken',
  taken_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(patient_id, medication_id, scheduled_date, scheduled_time)
);

CREATE INDEX IF NOT EXISTS idx_symptom_logs_patient_created
  ON symptom_logs (patient_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_risk_predictions_patient_created
  ON risk_predictions (patient_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_prediction_alerts_prediction
  ON prediction_alerts (prediction_id, alert_time ASC);

CREATE INDEX IF NOT EXISTS idx_prediction_outcomes_prediction
  ON prediction_outcomes (prediction_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_medications_patient_active
  ON medications (patient_id, active);

CREATE INDEX IF NOT EXISTS idx_dose_logs_patient_date
  ON dose_logs (patient_id, scheduled_date);
