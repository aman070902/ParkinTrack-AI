INSERT INTO patients (
  name,
  email,
  password_hash,
  age,
  severity_stage,
  diagnosis_year,
  medications,
  main_symptoms
)
VALUES
  (
    'Maya Thompson',
    'maya.demo@parkintrack.ai',
    '$2b$12$mtfV6yXcB/zzflWCD6mCOOjl241lpt70wOoEQhyF2mccnZfOc0spm',
    62,
    2,
    2021,
    '["Levodopa / Carbidopa", "MAO-B inhibitors"]',
    '["Tremor", "Sleep issues"]'
  ),
  (
    'Robert Chen',
    'robert.demo@parkintrack.ai',
    '$2b$12$mtfV6yXcB/zzflWCD6mCOOjl241lpt70wOoEQhyF2mccnZfOc0spm',
    71,
    3,
    2018,
    '["Levodopa / Carbidopa", "Dopamine agonists", "Amantadine"]',
    '["Stiffness", "Slow movement", "Balance issues"]'
  ),
  (
    'Elena Garcia',
    'elena.demo@parkintrack.ai',
    '$2b$12$mtfV6yXcB/zzflWCD6mCOOjl241lpt70wOoEQhyF2mccnZfOc0spm',
    76,
    4,
    2015,
    '["Levodopa / Carbidopa", "COMT inhibitors", "Duopa"]',
    '["Freezing of gait", "Balance issues", "Speech changes"]'
  )
ON CONFLICT (email) DO UPDATE SET
  name = EXCLUDED.name,
  age = EXCLUDED.age,
  severity_stage = EXCLUDED.severity_stage,
  diagnosis_year = EXCLUDED.diagnosis_year,
  medications = EXCLUDED.medications,
  main_symptoms = EXCLUDED.main_symptoms;

DELETE FROM symptom_logs
WHERE patient_id IN (
  SELECT id FROM patients WHERE email IN (
    'maya.demo@parkintrack.ai',
    'robert.demo@parkintrack.ai',
    'elena.demo@parkintrack.ai'
  )
);

DELETE FROM risk_predictions
WHERE patient_id IN (
  SELECT id FROM patients WHERE email IN (
    'maya.demo@parkintrack.ai',
    'robert.demo@parkintrack.ai',
    'elena.demo@parkintrack.ai'
  )
);

INSERT INTO symptom_logs (
  patient_id,
  tremor_score,
  stiffness_score,
  movement_score,
  balance_score,
  sleep_score,
  medication_taken,
  medication_time,
  webcam_score,
  risk_score,
  notes,
  created_at
)
SELECT p.id, v.tremor_score, v.stiffness_score, v.movement_score, v.balance_score, v.sleep_score,
       v.medication_taken, v.medication_time, v.webcam_score, v.risk_score, v.notes, v.created_at
FROM patients p
JOIN (
  VALUES
    ('maya.demo@parkintrack.ai', 2, 1, 2, 1, 3, true,  NOW() - INTERVAL '9 days' + INTERVAL '7 hours', 34, 32, 'Mild morning tremor, slept poorly.', NOW() - INTERVAL '9 days'),
    ('maya.demo@parkintrack.ai', 2, 2, 2, 1, 2, true,  NOW() - INTERVAL '8 days' + INTERVAL '7 hours', 36, 34, 'Good adherence, mild stiffness.', NOW() - INTERVAL '8 days'),
    ('maya.demo@parkintrack.ai', 3, 2, 2, 2, 3, false, NULL, 42, 41, 'Missed midday dose, tremor increased.', NOW() - INTERVAL '7 days'),
    ('maya.demo@parkintrack.ai', 2, 1, 2, 1, 2, true,  NOW() - INTERVAL '6 days' + INTERVAL '7 hours', 37, 35, 'Stable movement test.', NOW() - INTERVAL '6 days'),
    ('maya.demo@parkintrack.ai', 3, 2, 3, 2, 3, true,  NOW() - INTERVAL '5 days' + INTERVAL '7 hours', 45, 44, 'More fatigue after poor sleep.', NOW() - INTERVAL '5 days'),
    ('maya.demo@parkintrack.ai', 2, 2, 2, 1, 2, true,  NOW() - INTERVAL '4 days' + INTERVAL '7 hours', 39, 38, 'Hydration helped symptoms.', NOW() - INTERVAL '4 days'),
    ('maya.demo@parkintrack.ai', 2, 1, 2, 1, 2, true,  NOW() - INTERVAL '3 days' + INTERVAL '7 hours', 35, 33, 'Stable day.', NOW() - INTERVAL '3 days'),
    ('maya.demo@parkintrack.ai', 3, 2, 2, 2, 3, true,  NOW() - INTERVAL '2 days' + INTERVAL '7 hours', 43, 38, 'Slight tremor increase before evening dose.', NOW() - INTERVAL '2 days'),

    ('robert.demo@parkintrack.ai', 2, 3, 3, 2, 3, true,  NOW() - INTERVAL '9 days' + INTERVAL '8 hours', 52, 55, 'Moderate stiffness before dose.', NOW() - INTERVAL '9 days'),
    ('robert.demo@parkintrack.ai', 3, 3, 3, 3, 3, true,  NOW() - INTERVAL '8 days' + INTERVAL '8 hours', 56, 58, 'Balance felt less steady.', NOW() - INTERVAL '8 days'),
    ('robert.demo@parkintrack.ai', 3, 4, 4, 3, 4, false, NULL, 63, 66, 'Late medication and poor sleep.', NOW() - INTERVAL '7 days'),
    ('robert.demo@parkintrack.ai', 2, 3, 3, 2, 3, true,  NOW() - INTERVAL '6 days' + INTERVAL '8 hours', 54, 56, 'Symptoms improved after rest.', NOW() - INTERVAL '6 days'),
    ('robert.demo@parkintrack.ai', 3, 4, 4, 3, 3, true,  NOW() - INTERVAL '5 days' + INTERVAL '8 hours', 61, 62, 'Slow movement during afternoon.', NOW() - INTERVAL '5 days'),
    ('robert.demo@parkintrack.ai', 3, 3, 4, 3, 4, true,  NOW() - INTERVAL '4 days' + INTERVAL '8 hours', 60, 60, 'Caregiver noted more stiffness.', NOW() - INTERVAL '4 days'),
    ('robert.demo@parkintrack.ai', 2, 3, 3, 2, 3, true,  NOW() - INTERVAL '3 days' + INTERVAL '8 hours', 55, 57, 'Steadier after morning walk.', NOW() - INTERVAL '3 days'),
    ('robert.demo@parkintrack.ai', 3, 4, 4, 3, 3, false, NULL, 64, 62, 'Missed dose during travel.', NOW() - INTERVAL '2 days'),

    ('elena.demo@parkintrack.ai', 4, 4, 4, 4, 4, true,  NOW() - INTERVAL '10 days' + INTERVAL '7 hours', 72, 74, 'Freezing episode near doorway.', NOW() - INTERVAL '10 days'),
    ('elena.demo@parkintrack.ai', 4, 5, 5, 4, 4, false, NULL, 79, 81, 'Missed morning dose, high stiffness.', NOW() - INTERVAL '9 days'),
    ('elena.demo@parkintrack.ai', 3, 4, 4, 4, 4, true,  NOW() - INTERVAL '8 days' + INTERVAL '7 hours', 70, 72, 'Caregiver check-in helped routine.', NOW() - INTERVAL '8 days'),
    ('elena.demo@parkintrack.ai', 4, 4, 5, 5, 4, true,  NOW() - INTERVAL '7 days' + INTERVAL '7 hours', 82, 84, 'Balance issues and freezing of gait.', NOW() - INTERVAL '7 days'),
    ('elena.demo@parkintrack.ai', 4, 4, 4, 4, 5, true,  NOW() - INTERVAL '6 days' + INTERVAL '7 hours', 76, 78, 'Very poor sleep increased fatigue.', NOW() - INTERVAL '6 days'),
    ('elena.demo@parkintrack.ai', 3, 4, 4, 4, 4, true,  NOW() - INTERVAL '5 days' + INTERVAL '7 hours', 71, 73, 'Improved after rest and hydration.', NOW() - INTERVAL '5 days'),
    ('elena.demo@parkintrack.ai', 4, 5, 5, 5, 4, false, NULL, 85, 87, 'Caregiver reported multiple freezing episodes.', NOW() - INTERVAL '4 days'),
    ('elena.demo@parkintrack.ai', 4, 4, 5, 4, 4, true,  NOW() - INTERVAL '3 days' + INTERVAL '7 hours', 80, 81, 'Doctor follow-up recommended.', NOW() - INTERVAL '3 days')
) AS v(email, tremor_score, stiffness_score, movement_score, balance_score, sleep_score, medication_taken, medication_time, webcam_score, risk_score, notes, created_at)
ON p.email = v.email;

INSERT INTO risk_predictions (
  patient_id,
  prediction_window_start,
  prediction_window_end,
  risk_percentage,
  risk_level,
  explanation,
  recommended_actions,
  created_at
)
SELECT p.id, v.prediction_window_start, v.prediction_window_end, v.risk_percentage,
       v.risk_level, v.explanation, v.recommended_actions::jsonb, v.created_at
FROM patients p
JOIN (
  VALUES
    ('maya.demo@parkintrack.ai', NOW(), NOW() + INTERVAL '24 hours', 38, 'Low', 'Symptoms are close to baseline with only mild tremor fluctuation.', '["Keep medication adherence consistent", "Hydration", "Rest after poor sleep"]', NOW() - INTERVAL '1 day'),
    ('maya.demo@parkintrack.ai', NOW(), NOW() + INTERVAL '72 hours', 42, 'Moderate', 'A few sleep and tremor changes suggest mild risk of symptom worsening.', '["Track sleep quality", "Medication adherence", "Caregiver check-in if tremor increases"]', NOW()),

    ('robert.demo@parkintrack.ai', NOW(), NOW() + INTERVAL '24 hours', 62, 'Moderate', 'Recent missed dose and stiffness scores are above baseline.', '["Medication adherence", "Caregiver check-in", "Rest", "Hydration"]', NOW() - INTERVAL '1 day'),
    ('robert.demo@parkintrack.ai', NOW(), NOW() + INTERVAL '72 hours', 67, 'Moderate', 'Movement and stiffness remain elevated over several days.', '["Review dose timing", "Caregiver check-in", "Doctor follow-up if stiffness persists"]', NOW()),

    ('elena.demo@parkintrack.ai', NOW(), NOW() + INTERVAL '24 hours', 81, 'High', 'Freezing of gait, balance issues, and missed doses are well above baseline.', '["Caregiver check-in", "Medication adherence", "Fall-risk precautions", "Doctor follow-up"]', NOW() - INTERVAL '1 day'),
    ('elena.demo@parkintrack.ai', NOW(), NOW() + INTERVAL '72 hours', 86, 'High', 'Multiple high movement and balance scores indicate elevated near-term risk.', '["Doctor follow-up", "Caregiver check-in", "Rest", "Hydration", "Avoid walking unassisted during OFF periods"]', NOW())
) AS v(email, prediction_window_start, prediction_window_end, risk_percentage, risk_level, explanation, recommended_actions, created_at)
ON p.email = v.email;
