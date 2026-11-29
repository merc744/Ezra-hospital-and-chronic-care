/*
  Ezra: condition catalog.
  Each condition lists what is worth tracking at home, symptoms to note, and when to get help.
  Thresholds follow published guidance (checked November 2026):
  - Blood pressure: WHO hypertension fact sheet (140/90 or higher is high; 180/120 or higher with symptoms needs care immediately).
  - Sickle cell fever: CDC and children's hospital guidance (38 C or higher needs prompt hospital care).
  - Heart failure weight: ESC Heart Failure Matters (tell your doctor about a gain of more than 2 kg in 3 days).
  - Kidney disease weight: CKD action zones (a gain of about 2 kg in 2 days, or new swelling).
  - HIV viral load: WHO 2023 policy brief (above 1000 copies/mL unsuppressed, 1000 or below suppressed).
  - Seizures: CDC seizure first aid (a seizure lasting longer than 5 minutes is an emergency).
  - Oxygen: NHS and WHO pulse oximeter advice (92% or below urgent; people with COPD may run lower, 88% is the usual floor).
  Ranges marked as general references are starting points only; a person's own care team may set different targets.

  Metric types:
    bp      systolic and diastolic in mmHg
    num     a number; thresholds lowU, low, high, highU (urgent outside lowU / highU)
    scale   0 to 10 severity
    mood    1 to 5, higher is better
    yesno   yes or no
  Optional per metric: trend { days, kg } flags weight gain; urgent text explains what to do.
*/
(function () {
  'use strict';

  var CALL = ' Call 112 or go to the nearest hospital now.';

  function bp() {
    return { id: 'bp', label: 'Blood pressure', unit: 'mmHg', type: 'bp',
      urgent: 'Blood pressure of 180/120 or higher is very high. If you also have chest pain, a severe headache, trouble breathing, confusion or blurred vision, call 112 or go to the nearest hospital now. If you feel well, sit quietly for 5 minutes, measure again and call your doctor today.' };
  }
  function pulse() { return { id: 'pulse', label: 'Resting pulse', unit: 'bpm', type: 'num', min: 25, max: 250, step: 1, low: 50, high: 101 }; }
  function weight(trend) { return { id: 'weight', label: 'Weight', unit: 'kg', type: 'num', min: 2, max: 400, step: 0.1, trend: trend || null }; }
  function temp(highU, msg) {
    return { id: 'temp', label: 'Temperature', unit: '°C', type: 'num', min: 30, max: 45, step: 0.1, high: 37.5, highU: highU || 39.5, urgent: msg || 'A very high temperature needs medical attention.' + CALL };
  }
  function scale(id, label) { return { id: id, label: label, unit: '/10', type: 'scale' }; }
  function yesno(id, label) { return { id: id, label: label, type: 'yesno' }; }

  var C = [
    /* Heart and blood pressure */
    { id: 'hypertension', name: 'High blood pressure (hypertension)', group: 'Heart and blood pressure', aka: 'bp hbp pressure', care: 'specialist',
      metrics: [bp(), pulse()],
      symptoms: ['Headache', 'Dizziness', 'Blurred vision', 'Nosebleed', 'Tiredness', { n: 'Chest pain', u: true }, { n: 'Trouble breathing', u: true }, { n: 'Confusion', u: true }],
      help: ['Blood pressure 180/120 or higher with chest pain, severe headache, trouble breathing, confusion or vision changes: call 112.', 'Two readings of 140/90 or higher on different days: see your doctor.', 'Measure seated, after 5 minutes of rest, at the same times each day.'] },
    { id: 'heart-failure', name: 'Heart failure', group: 'Heart and blood pressure', aka: 'cardiac failure weak heart', care: 'specialist',
      metrics: [weight({ days: 3, kg: 2 }), bp(), pulse(), scale('breath', 'Breathlessness')],
      symptoms: ['Swollen ankles or legs', 'Needed more pillows to sleep', 'Cough at night', 'Very tired', { n: 'Breathless at rest', u: true }, { n: 'Chest pain', u: true }, { n: 'Fainted', u: true }],
      help: ['Weigh yourself every morning after using the toilet and before eating.', 'Weight up more than 2 kg in 3 days, or more swelling: call your doctor or nurse today.', 'Breathless at rest, chest pain or fainting: call 112.'] },
    { id: 'heart-disease', name: 'Coronary heart disease or angina', group: 'Heart and blood pressure', aka: 'chd cad angina heart attack', care: 'specialist',
      metrics: [bp(), pulse(), scale('chestpain', 'Chest pain')],
      symptoms: ['Chest tightness on effort', 'Breathless on effort', 'Palpitations', { n: 'Chest pain at rest', u: true }, { n: 'Pain spreading to arm, jaw or back', u: true }, { n: 'Cold sweat with chest pain', u: true }],
      help: ['Chest pain that does not ease with rest or your prescribed medicine, or that spreads to your arm, jaw or back: call 112.', 'Angina that is coming more often or with less effort: see your doctor soon.'] },
    { id: 'stroke', name: 'Life after a stroke', group: 'Heart and blood pressure', aka: 'stroke recovery cva', care: 'specialist',
      metrics: [bp(), scale('fatigue', 'Tiredness')],
      symptoms: ['Muscle stiffness', 'Low mood', 'Trouble sleeping', { n: 'New face drooping', u: true }, { n: 'New arm or leg weakness', u: true }, { n: 'New trouble speaking', u: true }],
      help: ['New face drooping, arm weakness or trouble speaking may be another stroke. Note the time and call 112 at once.', 'Keep blood pressure in the range your doctor set.'] },
    { id: 'cholesterol', name: 'High cholesterol', group: 'Heart and blood pressure', aka: 'lipids dyslipidaemia dyslipidemia', care: 'specialist',
      metrics: [{ id: 'chol', label: 'Total cholesterol', unit: 'mmol/L', type: 'num', min: 1, max: 20, step: 0.1, high: 5.0, lab: true }, weight()],
      symptoms: ['Muscle aches on medicine'],
      help: ['A total cholesterol below 5 mmol/L is a common general target. Your doctor may set a lower one.'] },

    /* Blood */
    { id: 'sickle-cell', name: 'Sickle cell disease', group: 'Blood', aka: 'scd sickle cell anaemia anemia ss sc crisis', care: 'specialist',
      metrics: [scale('pain', 'Pain'), temp(38.0, 'A temperature of 38°C or higher can be the first sign of a serious infection in sickle cell disease. Go to the hospital now. Do not wait to see if it settles.'), yesno('crisis', 'Pain crisis today')],
      symptoms: ['Joint or bone pain', 'Yellow eyes', 'Very tired', 'Dark urine', { n: 'Chest pain', u: true }, { n: 'Trouble breathing', u: true }, { n: 'Swollen belly', u: true }, { n: 'Sudden weakness or trouble speaking', u: true }, { n: 'Severe headache', u: true }],
      help: ['Fever of 38°C or higher: go to the hospital right away.', 'Chest pain, trouble breathing, a swollen belly, sudden weakness or a severe headache: call 112.', 'Pain that does not ease with your home treatment: go to the hospital.', 'Drink water through the day. Use the Water tracker on Today.'] },
    { id: 'anaemia', name: 'Anaemia', group: 'Blood', aka: 'anemia low blood iron low hb', care: 'specialist',
      metrics: [{ id: 'hb', label: 'Haemoglobin (Hb)', unit: 'g/dL', type: 'num', min: 2, max: 22, step: 0.1, low: 10, lab: true }, scale('fatigue', 'Tiredness')],
      symptoms: ['Dizziness', 'Pale skin', 'Breathless on effort', 'Fast heartbeat', { n: 'Fainted', u: true }, { n: 'Black or bloody stools', u: true }],
      help: ['Fainting, chest pain or black, bloody stools: go to the hospital.', 'Your doctor will tell you your target Hb. Ezra marks results below 10 g/dL as low.'] },

    /* Hormones and metabolism */
    { id: 'diabetes', name: 'Diabetes (type 1 or type 2)', group: 'Hormones and metabolism', aka: 'sugar blood sugar dm t1d t2d glucose insulin', module: 'diabetes', care: 'diabetes' },
    { id: 'prediabetes', name: 'Prediabetes', group: 'Hormones and metabolism', aka: 'borderline sugar', module: 'diabetes', care: 'diabetes' },
    { id: 'gestational-diabetes', name: 'Diabetes in pregnancy (gestational)', group: 'Hormones and metabolism', aka: 'gdm pregnancy sugar', module: 'diabetes', care: 'obgyn' },
    { id: 'thyroid-under', name: 'Underactive thyroid (hypothyroidism)', group: 'Hormones and metabolism', aka: 'thyroid hypo', care: 'specialist',
      metrics: [weight(), pulse(), { id: 'tsh', label: 'TSH', unit: 'mIU/L', type: 'num', min: 0, max: 200, step: 0.01, lab: true }],
      symptoms: ['Very tired', 'Feeling cold', 'Weight gain', 'Constipation', 'Low mood', 'Dry skin'],
      help: ['TSH targets vary by lab and person. Ezra records it so you can show the trend to your doctor.'] },
    { id: 'thyroid-over', name: 'Overactive thyroid (hyperthyroidism)', group: 'Hormones and metabolism', aka: 'thyroid hyper graves goitre goiter', care: 'specialist',
      metrics: [pulse(), weight(), { id: 'tsh', label: 'TSH', unit: 'mIU/L', type: 'num', min: 0, max: 200, step: 0.01, lab: true }],
      symptoms: ['Fast heartbeat', 'Shaky hands', 'Weight loss', 'Feeling hot', 'Anxiety', { n: 'Fever with confusion', u: true }],
      help: ['A racing heart with fever, confusion or vomiting: call 112.'] },
    { id: 'obesity', name: 'Weight management (obesity)', group: 'Hormones and metabolism', aka: 'overweight weight loss bmi', care: 'specialist',
      metrics: [weight(), { id: 'waist', label: 'Waist', unit: 'cm', type: 'num', min: 30, max: 250, step: 0.5 }],
      symptoms: ['Joint pain', 'Snoring', 'Breathless on effort'],
      help: ['Weigh at the same time of day, on the same scale. Weekly is enough.'] },
    { id: 'gout', name: 'Gout', group: 'Hormones and metabolism', aka: 'uric acid', care: 'specialist',
      metrics: [scale('pain', 'Joint pain'), yesno('flare', 'Flare today'), { id: 'uric', label: 'Uric acid', unit: 'mg/dL', type: 'num', min: 0, max: 30, step: 0.1, lab: true }],
      symptoms: ['Big toe', 'Ankle', 'Knee', 'Swelling', 'Redness', { n: 'Fever with a hot joint', u: true }],
      help: ['A hot, swollen joint with fever needs to be seen the same day.'] },

    /* Lungs */
    { id: 'asthma', name: 'Asthma', group: 'Lungs and breathing', aka: 'wheeze inhaler', module: 'asthma', care: 'asthma' },
    { id: 'copd', name: 'COPD (chronic bronchitis or emphysema)', group: 'Lungs and breathing', aka: 'emphysema chronic bronchitis lung', care: 'asthma',
      metrics: [{ id: 'spo2', label: 'Oxygen (SpO2)', unit: '%', type: 'num', min: 50, max: 100, step: 1, lowU: 88, urgent: 'Oxygen below 88% is low even for people with COPD.' + CALL }, scale('breath', 'Breathlessness'), pulse()],
      symptoms: ['More cough', 'More phlegm', 'Phlegm changed colour', 'Wheeze', { n: 'Breathless at rest', u: true }, { n: 'Blue lips or confusion', u: true }],
      help: ['More breathless than usual, more phlegm or a change in its colour: start your rescue plan and call your doctor.', 'Oxygen below 88%, blue lips, confusion or breathless at rest: call 112.', 'Your care team may give you a personal oxygen target.'] },
    { id: 'tb', name: 'Tuberculosis (on treatment)', group: 'Infections that need long treatment', aka: 'tb tuberculosis', care: 'specialist',
      metrics: [weight(), temp(), scale('cough', 'Cough')],
      symptoms: ['Night sweats', 'Cough', 'Poor appetite', 'Yellow eyes or skin', 'Rash', { n: 'Coughing up blood', u: true }, { n: 'Trouble breathing', u: true }],
      help: ['Take every dose. Use Medicines on Today to tick each one.', 'Yellow eyes or skin, a rash, or vomiting on treatment: call your TB clinic today.', 'Coughing up blood or trouble breathing: go to the hospital.'] },

    /* Kidneys and liver */
    { id: 'ckd', name: 'Chronic kidney disease', group: 'Kidneys and liver', aka: 'ckd kidney renal dialysis', care: 'specialist',
      metrics: [bp(), weight({ days: 2, kg: 2 }), { id: 'egfr', label: 'eGFR', unit: 'mL/min', type: 'num', min: 1, max: 150, step: 1, low: 60, lab: true }],
      symptoms: ['Swollen feet or ankles', 'Very tired', 'Passing less urine', 'Itching', 'Poor appetite', { n: 'Trouble breathing', u: true }, { n: 'Confusion', u: true }, { n: 'Chest pain', u: true }],
      help: ['Weight up about 2 kg in 2 days, or new swelling: call your kidney doctor.', 'Trouble breathing, chest pain or confusion: call 112.', 'Check blood pressure as your doctor advised. Kidney damage and high blood pressure feed each other.'] },
    { id: 'hepatitis-b', name: 'Hepatitis B', group: 'Kidneys and liver', aka: 'hbv hep b liver', care: 'specialist',
      metrics: [{ id: 'alt', label: 'ALT', unit: 'U/L', type: 'num', min: 0, max: 5000, step: 1, lab: true }, { id: 'hbvdna', label: 'HBV DNA', unit: 'IU/mL', type: 'num', min: 0, max: 1e10, step: 1, lab: true }],
      symptoms: ['Tiredness', 'Right-side belly pain', 'Dark urine', 'Yellow eyes', { n: 'Vomiting blood', u: true }, { n: 'Confusion or very sleepy', u: true }, { n: 'Swollen belly', u: true }],
      help: ['Vomiting blood, confusion or a swollen belly: call 112.', 'Lab ranges differ. Ezra records results so you can see the trend with your doctor.'] },
    { id: 'hepatitis-c', name: 'Hepatitis C', group: 'Kidneys and liver', aka: 'hcv hep c liver', care: 'specialist',
      metrics: [{ id: 'alt', label: 'ALT', unit: 'U/L', type: 'num', min: 0, max: 5000, step: 1, lab: true }, scale('fatigue', 'Tiredness')],
      symptoms: ['Tiredness', 'Dark urine', 'Yellow eyes', { n: 'Vomiting blood', u: true }, { n: 'Confusion', u: true }],
      help: ['Vomiting blood or confusion: call 112.'] },

    /* Infections that need long treatment */
    { id: 'hiv', name: 'HIV', group: 'Infections that need long treatment', aka: 'hiv aids art arv', care: 'specialist',
      metrics: [{ id: 'vl', label: 'Viral load', unit: 'copies/mL', type: 'num', min: 0, max: 1e8, step: 1, lab: true, vl: true }, { id: 'cd4', label: 'CD4 count', unit: 'cells/mm³', type: 'num', min: 0, max: 3000, step: 1, low: 200, lab: true }],
      symptoms: ['Missed a dose', 'Side effects', 'Fever', 'Weight loss', 'Night sweats', { n: 'Trouble breathing', u: true }, { n: 'Severe headache or stiff neck', u: true }],
      help: ['Take your medicine every day. Use Medicines on Today to tick each dose.', 'WHO: a viral load above 1000 copies/mL is unsuppressed. Talk to your clinic about adherence support and a repeat test.', 'A severe headache, stiff neck or trouble breathing: go to the hospital.'] },

    /* Brain and nerves */
    { id: 'epilepsy', name: 'Epilepsy or seizures', group: 'Brain and nerves', aka: 'seizure fits convulsion', care: 'specialist',
      metrics: [yesno('seizure', 'Seizure today'), { id: 'dur', label: 'Longest seizure', unit: 'min', type: 'num', min: 0, max: 120, step: 0.5, highU: 5, urgent: 'A seizure lasting longer than 5 minutes is an emergency.' + CALL }],
      symptoms: ['Missed a dose', 'Poor sleep', 'Stress', 'Flashing lights', 'Alcohol', 'Illness or fever', { n: 'Injured during seizure', u: true }, { n: 'Another seizure soon after', u: true }, { n: 'Trouble breathing after', u: true }],
      help: ['Seizure longer than 5 minutes, another seizure soon after, trouble breathing, an injury, or a seizure in water or in pregnancy: call 112.', 'During a seizure: time it, move hard objects away, turn the person on their side. Do not put anything in their mouth.'] },
    { id: 'migraine', name: 'Migraine', group: 'Brain and nerves', aka: 'headache', care: 'specialist',
      metrics: [scale('pain', 'Headache'), { id: 'hours', label: 'How long', unit: 'hours', type: 'num', min: 0, max: 168, step: 0.5 }],
      symptoms: ['Light hurts', 'Sound hurts', 'Nausea', 'Aura', 'Poor sleep', 'Skipped meal', 'Stress', 'Period', { n: 'Sudden worst headache ever', u: true }, { n: 'Headache with weakness or confusion', u: true }, { n: 'Headache with fever and stiff neck', u: true }],
      help: ['A sudden, very severe headache, or a headache with weakness, confusion, fever and a stiff neck: call 112.'] },
    { id: 'parkinsons', name: 'Parkinson’s disease', group: 'Brain and nerves', aka: 'parkinson tremor', care: 'specialist',
      metrics: [scale('stiff', 'Stiffness'), yesno('fall', 'Fell today')],
      symptoms: ['Tremor', 'Slow movement', 'Freezing', 'Trouble swallowing', 'Constipation', { n: 'Fall with injury', u: true }],
      help: ['A fall with injury, or choking: get help now.'] },

    /* Mental health */
    { id: 'depression', name: 'Depression', group: 'Mental health', aka: 'low mood sad', care: 'specialist',
      metrics: [{ id: 'mood', label: 'Mood', type: 'mood' }, scale('anx', 'Worry')],
      symptoms: ['Poor sleep', 'Sleeping too much', 'No interest in things', 'Poor appetite', 'Hard to focus', { n: 'Thoughts of harming myself', u: true }],
      help: ['If you are thinking about harming yourself, you deserve help now. Call 112 or go to the nearest hospital, and tell someone you trust.', 'Low mood most days for two weeks or more: talk to a doctor.'] },
    { id: 'anxiety', name: 'Anxiety or panic', group: 'Mental health', aka: 'panic worry stress', care: 'specialist',
      metrics: [scale('anx', 'Anxiety'), yesno('panic', 'Panic attack today')],
      symptoms: ['Racing heart', 'Poor sleep', 'Restless', 'Muscle tension', 'Avoiding places', { n: 'Thoughts of harming myself', u: true }],
      help: ['If you are thinking about harming yourself, call 112 or go to the nearest hospital, and tell someone you trust.', 'Chest pain that is new or different from your usual panic: get it checked.'] },
    { id: 'bipolar', name: 'Bipolar disorder', group: 'Mental health', aka: 'manic mania', care: 'specialist',
      metrics: [{ id: 'mood', label: 'Mood', type: 'mood' }, scale('energy', 'Energy')],
      symptoms: ['Little sleep without feeling tired', 'Racing thoughts', 'Spending a lot', 'Low mood', { n: 'Thoughts of harming myself', u: true }],
      help: ['If you are thinking about harming yourself, call 112 or go to the nearest hospital.', 'Several nights of very little sleep: contact your care team early.'] },
    { id: 'schizophrenia', name: 'Schizophrenia or psychosis', group: 'Mental health', aka: 'psychosis voices', care: 'specialist',
      metrics: [{ id: 'mood', label: 'Mood', type: 'mood' }, scale('stress', 'Stress')],
      symptoms: ['Poor sleep', 'Hearing or seeing things', 'Missed medicine', 'Side effects', { n: 'Thoughts of harming myself or others', u: true }],
      help: ['If you or someone else may be in danger, call 112.', 'Early signs coming back, or missed medicine: contact your care team.'] },

    /* Joints and muscles */
    { id: 'osteoarthritis', name: 'Osteoarthritis', group: 'Joints, bones and muscles', aka: 'arthritis knee hip joint', care: 'specialist',
      metrics: [scale('pain', 'Joint pain'), { id: 'stiff', label: 'Morning stiffness', unit: 'min', type: 'num', min: 0, max: 600, step: 5 }],
      symptoms: ['Knee', 'Hip', 'Hands', 'Back', 'Swelling', 'Clicking'],
      help: ['A hot, red, swollen joint with fever needs to be seen the same day.'] },
    { id: 'rheumatoid', name: 'Rheumatoid arthritis', group: 'Joints, bones and muscles', aka: 'ra arthritis', care: 'specialist',
      metrics: [scale('pain', 'Joint pain'), { id: 'stiff', label: 'Morning stiffness', unit: 'min', type: 'num', min: 0, max: 600, step: 5 }, { id: 'swollen', label: 'Swollen joints', unit: 'joints', type: 'num', min: 0, max: 28, step: 1 }],
      symptoms: ['Hands', 'Wrists', 'Feet', 'Tiredness', 'Flare', { n: 'Fever on treatment', u: true }],
      help: ['Fever or signs of infection while on treatment that lowers immunity: call your doctor today.'] },
    { id: 'back-pain', name: 'Chronic back pain', group: 'Joints, bones and muscles', aka: 'lower back spine', care: 'specialist',
      metrics: [scale('pain', 'Back pain')],
      symptoms: ['Pain down the leg', 'Stiffness', 'Poor sleep', { n: 'Numbness around bottom or genitals', u: true }, { n: 'Loss of bladder or bowel control', u: true }, { n: 'Weakness in both legs', u: true }],
      help: ['Numbness around the bottom or genitals, losing control of bladder or bowels, or weakness in both legs: go to the hospital now.'] },
    { id: 'lupus', name: 'Lupus (SLE)', group: 'Joints, bones and muscles', aka: 'sle autoimmune', care: 'specialist',
      metrics: [scale('pain', 'Joint pain'), scale('fatigue', 'Tiredness'), temp()],
      symptoms: ['Rash', 'Mouth ulcers', 'Hair loss', 'Swollen ankles', { n: 'Chest pain', u: true }, { n: 'Trouble breathing', u: true }, { n: 'Seizure', u: true }],
      help: ['Chest pain, trouble breathing or a seizure: call 112.', 'Swollen ankles or foamy urine: see your doctor soon.'] },
    { id: 'osteoporosis', name: 'Osteoporosis', group: 'Joints, bones and muscles', aka: 'weak bones', care: 'specialist',
      metrics: [scale('pain', 'Pain'), yesno('fall', 'Fell today')],
      symptoms: ['Back pain', 'Loss of height', { n: 'Fall with pain or injury', u: true }],
      help: ['A fall followed by pain or not being able to stand: get help now.'] },

    /* Skin */
    { id: 'eczema', name: 'Eczema', group: 'Skin', aka: 'atopic dermatitis', care: 'specialist',
      metrics: [scale('itch', 'Itch'), yesno('flare', 'Flare today')],
      symptoms: ['Dry skin', 'Broken skin', 'Poor sleep from itch', 'Weeping skin', { n: 'Painful blisters with fever', u: true }],
      help: ['Weeping, crusted or very painful skin with fever: see a doctor the same day.'] },
    { id: 'psoriasis', name: 'Psoriasis', group: 'Skin', aka: 'plaques', care: 'specialist',
      metrics: [scale('itch', 'Itch'), scale('pain', 'Joint pain')],
      symptoms: ['New plaques', 'Scalp', 'Nails', 'Joint pain'],
      help: ['Joint pain with psoriasis is worth telling your doctor about.'] },

    /* Women's health */
    { id: 'period', name: 'Period and cycle tracking', group: 'Women’s health', aka: 'menstruation menses cycle', module: 'period', care: 'obgyn' },
    { id: 'pcos', name: 'Polycystic ovary syndrome (PCOS)', group: 'Women’s health', aka: 'pcos ovary', care: 'obgyn',
      metrics: [weight(), scale('pain', 'Pelvic pain')],
      symptoms: ['Missed period', 'Acne', 'Extra hair growth', 'Hair thinning', 'Low mood'],
      help: ['Use Period and cycle tracking alongside this to see your cycle pattern.'] },
    { id: 'endometriosis', name: 'Endometriosis', group: 'Women’s health', aka: 'endo pelvic pain', care: 'obgyn',
      metrics: [scale('pain', 'Pelvic pain')],
      symptoms: ['Painful periods', 'Pain during sex', 'Pain passing stool', 'Heavy bleeding', 'Tiredness', { n: 'Fainted from pain', u: true }],
      help: ['Pain that stops you from normal life is worth a specialist review.', 'Fainting or severe pain with fever: go to the hospital.'] },
    { id: 'fibroids', name: 'Fibroids', group: 'Women’s health', aka: 'uterine fibroids myoma', care: 'obgyn',
      metrics: [scale('pain', 'Pelvic pain'), { id: 'pads', label: 'Pads or tampons used', unit: 'today', type: 'num', min: 0, max: 60, step: 1 }],
      symptoms: ['Heavy bleeding', 'Clots', 'Passing urine often', 'Belly swelling', { n: 'Soaking a pad every hour', u: true }, { n: 'Dizzy or faint', u: true }],
      help: ['Soaking a pad or tampon every hour for a few hours, or feeling faint: go to the hospital.'] },

    /* Cancer */
    { id: 'cancer', name: 'Cancer (during or after treatment)', group: 'Cancer', aka: 'chemo chemotherapy tumour tumor oncology breast prostate cervical', care: 'specialist',
      metrics: [temp(38.0, 'A temperature of 38°C or higher during cancer treatment can mean a serious infection. Call your cancer team now, or go to the hospital.'), weight(), scale('pain', 'Pain'), scale('fatigue', 'Tiredness')],
      symptoms: ['Nausea', 'Vomiting', 'Mouth sores', 'Diarrhoea', 'Poor appetite', { n: 'Shivering or chills', u: true }, { n: 'Trouble breathing', u: true }, { n: 'Bleeding that will not stop', u: true }],
      help: ['Fever of 38°C or higher, shivering or feeling suddenly unwell during treatment: call your cancer team or go to the hospital now.'] },

    /* Eyes and others */
    { id: 'glaucoma', name: 'Glaucoma', group: 'Eyes', aka: 'eye pressure', care: 'specialist',
      metrics: [{ id: 'iop', label: 'Eye pressure', unit: 'mmHg', type: 'num', min: 0, max: 80, step: 1, high: 22, lab: true }],
      symptoms: ['Blurred vision', 'Missed eye drops', { n: 'Sudden eye pain with red eye', u: true }, { n: 'Sudden loss of vision', u: true }],
      help: ['Sudden eye pain with a red eye, halos and vomiting, or sudden loss of vision: go to the hospital now.', 'Ezra marks eye pressure above 21 mmHg. Your eye doctor may set a lower target.'] },
    { id: 'bph', name: 'Enlarged prostate (BPH)', group: 'Kidneys and liver', aka: 'prostate urine', care: 'specialist',
      metrics: [{ id: 'night', label: 'Times up at night to pass urine', unit: 'times', type: 'num', min: 0, max: 20, step: 1 }],
      symptoms: ['Weak stream', 'Urgency', 'Dribbling', { n: 'Cannot pass urine', u: true }, { n: 'Blood in urine', u: true }],
      help: ['Not able to pass urine at all: go to the hospital now.'] },
    { id: 'ulcer', name: 'Peptic ulcer', group: 'Kidneys and liver', aka: 'ulcer stomach gastritis', care: 'specialist',
      metrics: [scale('pain', 'Stomach pain')],
      symptoms: ['Heartburn', 'Bloating', 'Pain after meals', { n: 'Vomiting blood', u: true }, { n: 'Black, tarry stools', u: true }, { n: 'Sudden severe belly pain', u: true }],
      help: ['Vomiting blood, black tarry stools or sudden severe belly pain: call 112.'] }
  ];

  var GROUP_ORDER = ['Heart and blood pressure', 'Hormones and metabolism', 'Blood', 'Lungs and breathing', 'Kidneys and liver',
    'Infections that need long treatment', 'Brain and nerves', 'Mental health', 'Joints, bones and muscles', 'Skin', 'Women’s health', 'Cancer', 'Eyes'];

  function custom(id, name) {
    return { id: id, name: name, group: 'Your own', custom: true, care: 'specialist',
      metrics: [scale('sev', 'How bad today'), { id: 'value', label: 'A number to track', unit: '', type: 'num', min: -100000, max: 100000, step: 'any' }],
      symptoms: [],
      help: ['If you feel suddenly much worse, call 112 or go to the nearest hospital.'] };
  }

  window.EZRA_CONDITIONS = { list: C, groups: GROUP_ORDER, custom: custom };
})();
