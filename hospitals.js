/*
  Ezra: Nigeria emergency and hospital data.
  Sources (checked November 2026):
  - State medical emergency lines: National Emergency Medical Service and Ambulance System (NEMSAS) list, August 2026.
  - 112 national emergency number: Nigerian Communications Commission.
  - Lagos 767: Lagos State Emergency Command and Control Centre.
  - Private hospitals, phone numbers and addresses: UK FCDO "Nigeria: list of medical facilities", updated 30 July 2026.
  - Public hospital phone numbers: each hospital's official website where one was published
    (UNTH, UPTH, National Hospital Abuja, UATH) or the FCDO list (LASUTH, FMC Asaba).
  A phone value of null means no number could be verified. The app then offers directions and the state emergency line.
  Cost level is an estimate from ownership and facility type: 1 lower, 2 moderate, 3 higher.
*/
(function () {
  'use strict';

  var STATES = {
    'Abia':        { zone: 'SE', lines: ['112', '08000000800'] },
    'Adamawa':     { zone: 'NE', lines: ['112', '1755', '07011111443'] },
    'Akwa Ibom':   { zone: 'SS', lines: ['112', '08000022322', '08000022422'] },
    'Anambra':     { zone: 'SE', lines: ['112', '5111', '08002200008'] },
    'Bauchi':      { zone: 'NE', lines: ['112', '07038636433'] },
    'Bayelsa':     { zone: 'SS', lines: ['112', '08002200223'] },
    'Benue':       { zone: 'NC', lines: ['112'], note: 'NEMSAS lists the Benue state line as not operational. Use 112.' },
    'Borno':       { zone: 'NE', lines: ['112', '08000000033'] },
    'Cross River': { zone: 'SS', lines: ['112'] },
    'Delta':       { zone: 'SS', lines: ['112', '07041008130', '07041008131'] },
    'Ebonyi':      { zone: 'SE', lines: ['112', '08086446891', '08086445736'] },
    'Edo':         { zone: 'SS', lines: ['112', '739', '09037999871'] },
    'Ekiti':       { zone: 'SW', lines: ['112', '08000606606'] },
    'Enugu':       { zone: 'SE', lines: ['112', '09074996090', '07066466429'] },
    'FCT Abuja':   { zone: 'NC', lines: ['112', '09157892931', '09157892932'] },
    'Gombe':       { zone: 'NE', lines: ['112', '07033825646'] },
    'Imo':         { zone: 'SE', lines: ['112'], note: 'NEMSAS lists the Imo state line as not operational. Use 112.' },
    'Jigawa':      { zone: 'NW', lines: ['112'] },
    'Kaduna':      { zone: 'NW', lines: ['112', '08064111599'] },
    'Kano':        { zone: 'NW', lines: ['112', '09019999920', '09049999914'] },
    'Katsina':     { zone: 'NW', lines: ['112'] },
    'Kebbi':       { zone: 'NW', lines: ['112'] },
    'Kogi':        { zone: 'NC', lines: ['112'] },
    'Kwara':       { zone: 'NC', lines: ['112', '09062010001', '09062010002'] },
    'Lagos':       { zone: 'SW', lines: ['112', '767'] },
    'Nasarawa':    { zone: 'NC', lines: ['112', '08144911269'] },
    'Niger':       { zone: 'NC', lines: ['112', '08022422953', '08155577513'] },
    'Ogun':        { zone: 'SW', lines: ['112', '08112000033'] },
    'Ondo':        { zone: 'SW', lines: ['112', '08055300300'] },
    'Osun':        { zone: 'SW', lines: ['112', '08111110532', '08111110561'] },
    'Oyo':         { zone: 'SW', lines: ['112', '615'] },
    'Plateau':     { zone: 'NC', lines: ['112', '09136982496'] },
    'Rivers':      { zone: 'SS', lines: ['112', '09040222281', '09040222283', '09040222285'] },
    'Sokoto':      { zone: 'NW', lines: ['112', '07045963318', '07071765080'] },
    'Taraba':      { zone: 'NE', lines: ['112', '07041122777', '07041100777'] },
    'Yobe':        { zone: 'NE', lines: ['112', '09169981792', '08000090009'] },
    'Zamfara':     { zone: 'NW', lines: ['112'] }
  };

  var ZONES = {
    NC: 'North Central', NE: 'North East', NW: 'North West',
    SE: 'South East', SS: 'South South', SW: 'South West'
  };

  // Shorthand builders
  var ALL = ['emergency', 'diabetes', 'asthma', 'obgyn', 'specialist', 'general'];
  var SPEC = ['diabetes', 'asthma', 'obgyn', 'specialist', 'general'];
  var GEN = ['diabetes', 'asthma', 'general'];

  function pub(state, name, area, address, phone, kind) {
    return { state: state, name: name, area: area, address: address, phone: phone || null,
      own: 'public', kind: kind || 'Teaching hospital', cost: 1, services: ALL };
  }
  function pvt(state, name, area, address, phone, services, cost, kind) {
    return { state: state, name: name, area: area, address: address, phone: phone || null,
      own: 'private', kind: kind || 'Private hospital', cost: cost, services: services };
  }

  var H = [
    // South West
    pub('Lagos', 'Lagos University Teaching Hospital (LUTH)', 'Idi-Araba, Surulere', 'Ishaga Road, Idi-Araba, Lagos', null),
    pub('Lagos', 'Lagos State University Teaching Hospital (LASUTH)', 'Ikeja', '1-5 Oba Akinjobi Way, Ikeja, Lagos', '+234 909 148 1560'),
    pub('Lagos', 'Federal Medical Centre, Ebute-Metta', 'Ebute-Metta', 'Ebute-Metta, Lagos Mainland', null, 'Federal medical centre'),
    pvt('Lagos', 'Euracare Multi-Specialist Hospital', 'Victoria Island', '293 Jide Oki Street, Victoria Island, Lagos', '+234 700 3872 2273', SPEC, 3),
    pvt('Lagos', 'Lagoon Hospitals', 'Ikoyi', '17b Bourdillon Road, Ikoyi, Lagos', null, ['general'], 3),
    pvt('Lagos', 'Lagoon Hospitals, Ikeja', 'Ikeja', '97/101 Obafemi Awolowo Avenue, Ikeja, Lagos', null, ['general'], 3),
    pvt('Lagos', 'Lagoon Hospitals, Victoria Island', 'Victoria Island', '13B Idejo Street, off Adeola Odeku Street, Victoria Island, Lagos', null, ['general'], 3),
    pvt('Lagos', 'The Eko Hospital, Ikeja', 'Ikeja', '31 Mobolaji Bank-Anthony Way, Ikeja, Lagos', '+234 1 271 6997', GEN, 3),
    pvt('Lagos', 'The Eko Hospital, Ikoyi', 'Ikoyi', '2 Lalupon Close, Ikoyi, Lagos', '+234 818 039 2148', GEN, 3),
    pvt('Lagos', 'The Eko Hospital, Surulere', 'Surulere', '34 Akerele Street, Surulere, Lagos', '+234 802 328 9643', GEN, 3),
    pvt('Lagos', 'St Nicholas Hospital, Lagos Island', 'Lagos Island', '57 Campbell Street, Lagos Island', '+234 1 271 8690', ['obgyn', 'general'], 3),
    pvt('Lagos', 'St Nicholas Hospital, Maryland', 'Maryland', '18 Faramobi Ajike Crescent, Maryland, Lagos', '+234 906 325 6299', SPEC, 3),
    pvt('Lagos', 'St Nicholas Hospital, Surulere', 'Surulere', '1 James Robertson Road, Surulere, Lagos', '+234 908 526 5764', SPEC, 3),
    pvt('Lagos', 'St Nicholas Hospital, Victoria Island', 'Victoria Island', '7b Etim Inyang Crescent, Victoria Island, Lagos', '+234 817 201 3306', SPEC, 3),
    pvt('Lagos', 'St Nicholas Hospital, Lekki Free Trade Zone', 'Lekki', 'Lekki Free Trade Zone, Akodo Road, off Lekki-Epe Expressway, Lagos', '+234 903 000 3800', ['emergency', 'diabetes', 'asthma', 'general'], 3),
    pvt('Lagos', 'CRI Clinic, Lekki', 'Lekki', 'VGC Shopping Complex, VGC, Lekki, Lagos', '+234 700 000 0199', ['emergency', 'diabetes', 'asthma', 'general'], 2, 'Private clinic'),
    pvt('Lagos', 'CRI Clinic, Ikeja', 'Ikeja', '26 Talabi Street, Adeniyi Jones, Ikeja, Lagos', '+234 700 000 0199', ['emergency', 'diabetes', 'asthma', 'general'], 2, 'Private clinic'),
    pvt('Lagos', 'Q-Life Family Clinic', 'Victoria Island', 'Plot 155A Prince Ade Odedina Street, off Ajose Adeogun, Victoria Island, Lagos', '+234 809 974 2000', ['general'], 2, 'Private clinic'),
    pub('Oyo', 'University College Hospital (UCH), Ibadan', 'Ibadan', 'Queen Elizabeth Road, Oritamefa, Ibadan', null),
    pub('Oyo', 'LAUTECH Teaching Hospital, Ogbomoso', 'Ogbomoso', 'Ogbomoso, Oyo State', null),
    pub('Ogun', 'Olabisi Onabanjo University Teaching Hospital', 'Sagamu', 'Sagamu, Ogun State', null),
    pub('Ogun', 'Federal Medical Centre, Abeokuta', 'Abeokuta', 'Idi-Aba, Abeokuta, Ogun State', null, 'Federal medical centre'),
    pub('Osun', 'Obafemi Awolowo University Teaching Hospitals Complex', 'Ile-Ife', 'Ile-Ife, Osun State', null),
    pub('Osun', 'UNIOSUN Teaching Hospital', 'Osogbo', 'Osogbo, Osun State', null),
    pub('Ondo', 'Federal Medical Centre, Owo', 'Owo', 'Owo, Ondo State', null, 'Federal medical centre'),
    pub('Ondo', 'University of Medical Sciences Teaching Hospital', 'Akure', 'Akure, Ondo State', null),
    pub('Ekiti', 'Federal Teaching Hospital, Ido-Ekiti', 'Ido-Ekiti', 'Ido-Ekiti, Ekiti State', null),
    pub('Ekiti', 'Ekiti State University Teaching Hospital', 'Ado-Ekiti', 'Ado-Ekiti, Ekiti State', null),

    // North Central and FCT
    pub('FCT Abuja', 'National Hospital Abuja', 'Central Business District', 'Central Business District, Abuja', '+234 809 752 0012'),
    pub('FCT Abuja', 'University of Abuja Teaching Hospital', 'Gwagwalada', 'Gwagwalada, FCT', '+234 704 004 5614'),
    pub('FCT Abuja', 'Federal Medical Centre, Jabi', 'Jabi', 'Jabi, Abuja', null, 'Federal medical centre'),
    pvt('FCT Abuja', 'Nisa Premier Hospital', 'Jabi', '15/21 Alex Ekwueme Way, Jabi, Abuja', '+234 817 420 9999', SPEC, 3),
    pvt('FCT Abuja', 'Cedarcrest Hospitals, Gudu', 'Gudu, Apo', '2 Sam Mbakwe Street, Gudu District, Apo, Abuja', '+234 908 700 5760', GEN, 3),
    pvt('FCT Abuja', 'Abuja Clinics', 'Maitama', '22 Amazon Street, Ministers’ Hill, Maitama, Abuja', '+234 803 665 0436', GEN, 3),
    pvt('FCT Abuja', 'Childcare and Wellness Clinic', 'Utako', '26 Anthony Enahoro Street, Utako, Abuja', '+234 803 366 2677', SPEC, 2, 'Private clinic'),
    pvt('FCT Abuja', 'Royal Specialist Hospital, Garki', 'Garki', '2 Kukawa Street, off Gimbiya Street, Area 11, Garki, Abuja', '+234 813 471 2000', ['general'], 2),
    pvt('FCT Abuja', 'Diff Hospitals', 'Maitama', '6 Udi Hills Close, Maitama, Abuja', null, SPEC, 3),
    pub('Kwara', 'University of Ilorin Teaching Hospital', 'Ilorin', 'Ilorin, Kwara State', null),
    pub('Plateau', 'Jos University Teaching Hospital', 'Jos', 'Jos, Plateau State', null),
    pub('Benue', 'Federal Medical Centre, Makurdi', 'Makurdi', 'Makurdi, Benue State', null, 'Federal medical centre'),
    pub('Benue', 'Benue State University Teaching Hospital', 'Makurdi', 'Makurdi, Benue State', null),
    pvt('Benue', 'Royal Specialist Hospital, Otukpo', 'Otukpo', '1 Agatu Street, Otukpo, Benue State', null, ['general'], 2),
    pub('Kogi', 'Federal Medical Centre, Lokoja', 'Lokoja', 'Lokoja, Kogi State', null, 'Federal medical centre'),
    pub('Nasarawa', 'Federal Medical Centre, Keffi', 'Keffi', 'Keffi, Nasarawa State', null, 'Federal medical centre'),
    pub('Nasarawa', 'Dalhatu Araf Specialist Hospital', 'Lafia', 'Lafia, Nasarawa State', null, 'Specialist hospital'),
    pub('Niger', 'Federal Medical Centre, Bida', 'Bida', 'Bida, Niger State', null, 'Federal medical centre'),
    pub('Niger', 'IBB Specialist Hospital', 'Minna', 'Minna, Niger State', null, 'Specialist hospital'),
    pvt('Niger', 'Cedarcrest Hospital, Jebba', 'Jebba', 'Senior Life Camp, Jebba, Niger State', '+234 705 215 9536', GEN, 2),
    pvt('Niger', 'Cedarcrest Hospital, Kainji', 'Kainji', 'Senior Camp Road, Kainji, Niger State', '+234 908 748 5657', GEN, 2),

    // South South
    pub('Rivers', 'University of Port Harcourt Teaching Hospital (UPTH)', 'Alakahia', 'East-West Road, Alakahia, Port Harcourt', '+234 701 020 7377'),
    pub('Rivers', 'Rivers State University Teaching Hospital', 'Port Harcourt', 'Port Harcourt, Rivers State', null),
    pvt('Rivers', 'Pamo Clinic', 'Port Harcourt', '300 Aba Road, Port Harcourt', '+234 803 303 0968', SPEC, 2),
    pvt('Rivers', 'First Rivers Hospital', 'Rumuomasi', '250 Port Harcourt/Aba Expressway, Rumuomasi, Port Harcourt', '+234 815 849 3600', ['general'], 2),
    pvt('Rivers', 'Atinu Critical Care Hospital', 'Elelenwo', '296 Old Refinery Road, Elelenwo, Port Harcourt', '+234 903 000 2187', ['general'], 2),
    pvt('Rivers', 'Nobsam Clinic', 'Trans Amadi', '44 Trans Amadi Road, Oginigba, Port Harcourt', '+234 803 309 1363', GEN, 2, 'Private clinic'),
    pub('Edo', 'University of Benin Teaching Hospital (UBTH)', 'Benin City', 'Ugbowo-Lagos Road, Benin City', null),
    pub('Edo', 'Irrua Specialist Teaching Hospital', 'Irrua', 'Irrua, Edo State', null),
    pvt('Edo', 'Lily Day Clinic', 'Benin City', '3 Afe Close, Benin City', null, ['general'], 2, 'Private clinic'),
    pub('Delta', 'Federal Medical Centre, Asaba', 'Asaba', 'Nnebisi Road, Isieke, Asaba', '+234 817 177 7722', 'Federal medical centre'),
    pub('Delta', 'Delta State University Teaching Hospital', 'Oghara', 'Oghara, Delta State', null),
    pvt('Delta', 'Lily Hospitals, Warri', 'Warri', '6 Brisibe Road, Warri', null, GEN, 2),
    pvt('Delta', 'Lana Hospital', 'Sapele', '48 Atufe Road, Sapele', '+234 803 812 5940', ['general'], 2),
    pub('Cross River', 'University of Calabar Teaching Hospital', 'Calabar', 'Calabar, Cross River State', null),
    pvt('Cross River', 'Bakor Hospitals', 'Calabar', '124 Murtala Mohammed Highway, Calabar', '+234 802 325 7055', ['general'], 2),
    pvt('Cross River', 'Arubah Specialist Hospital', 'Calabar', '23 Nsefik Eyo Close, off Ndidem Usang Iso Road, Calabar', '+234 811 333 3822', ['general'], 2),
    pub('Akwa Ibom', 'University of Uyo Teaching Hospital', 'Uyo', 'Uyo, Akwa Ibom State', null),
    pvt('Akwa Ibom', 'Samaritan Hospital', 'Eket', '7 Ekong Uko Street, Eket', '+234 806 475 2204', GEN, 2),
    pub('Bayelsa', 'Federal Medical Centre, Yenagoa', 'Yenagoa', 'Yenagoa, Bayelsa State', null, 'Federal medical centre'),
    pub('Bayelsa', 'Niger Delta University Teaching Hospital', 'Okolobiri', 'Okolobiri, Bayelsa State', null),

    // South East
    pub('Enugu', 'University of Nigeria Teaching Hospital (UNTH)', 'Ituku-Ozalla', 'Ituku-Ozalla, Enugu', '+234 703 132 2008'),
    pub('Enugu', 'Enugu State University Teaching Hospital', 'Enugu', 'Parklane, Enugu', null),
    pvt('Enugu', 'Niger Foundation Hospital', 'Independence Layout', '5 Presidential Close, off Alvan Ikoku Street, Independence Layout, Enugu', '+234 706 569 3009', SPEC, 3),
    pub('Anambra', 'Nnamdi Azikiwe University Teaching Hospital', 'Nnewi', 'Nnewi, Anambra State', null),
    pub('Anambra', 'Chukwuemeka Odumegwu Ojukwu University Teaching Hospital', 'Awka', 'Awka, Anambra State', null),
    pvt('Anambra', 'Holy Rosary Specialist Hospital and Maternity', 'Onitsha', 'Mission Road, Onitsha', '+234 902 625 4435', ['obgyn', 'general'], 2),
    pub('Abia', 'Federal Medical Centre, Umuahia', 'Umuahia', 'Umuahia, Abia State', null, 'Federal medical centre'),
    pub('Abia', 'Abia State University Teaching Hospital', 'Aba', 'Aba, Abia State', null),
    pub('Imo', 'Federal University Teaching Hospital, Owerri', 'Owerri', 'Owerri, Imo State', null),
    pub('Imo', 'Imo State University Teaching Hospital', 'Orlu', 'Orlu, Imo State', null),
    pub('Ebonyi', 'Alex Ekwueme Federal University Teaching Hospital', 'Abakaliki', 'Abakaliki, Ebonyi State', null),

    // North West
    pub('Kano', 'Aminu Kano Teaching Hospital', 'Kano', 'Zaria Road, Kano', null),
    pub('Kano', 'Murtala Muhammad Specialist Hospital', 'Kano', 'Kano City', null, 'Specialist hospital'),
    pub('Kaduna', 'Ahmadu Bello University Teaching Hospital', 'Zaria', 'Shika, Zaria, Kaduna State', null),
    pub('Kaduna', 'Barau Dikko Teaching Hospital', 'Kaduna', 'Kaduna, Kaduna State', null),
    pub('Sokoto', 'Usmanu Danfodiyo University Teaching Hospital', 'Sokoto', 'Sokoto, Sokoto State', null),
    pub('Katsina', 'Federal Teaching Hospital, Katsina', 'Katsina', 'Katsina, Katsina State', null),
    pub('Kebbi', 'Federal Medical Centre, Birnin Kebbi', 'Birnin Kebbi', 'Birnin Kebbi, Kebbi State', null, 'Federal medical centre'),
    pub('Jigawa', 'Federal Medical Centre, Birnin Kudu', 'Birnin Kudu', 'Birnin Kudu, Jigawa State', null, 'Federal medical centre'),
    pub('Zamfara', 'Federal Medical Centre, Gusau', 'Gusau', 'Gusau, Zamfara State', null, 'Federal medical centre'),

    // North East
    pub('Borno', 'University of Maiduguri Teaching Hospital', 'Maiduguri', 'Bama Road, Maiduguri', null),
    pvt('Borno', 'Royal Specialist Hospital, Maiduguri', 'Maiduguri', 'Gombe Road, after Giwa Barracks, Maiduguri', null, ['general'], 2),
    pub('Bauchi', 'Abubakar Tafawa Balewa University Teaching Hospital', 'Bauchi', 'Bauchi, Bauchi State', null),
    pvt('Bauchi', 'Reemee Medicare', 'Bauchi', '6 Rimi Road, GRA, Bauchi', '+234 807 222 4416', ['general'], 2),
    pub('Gombe', 'Federal Teaching Hospital, Gombe', 'Gombe', 'Gombe, Gombe State', null),
    pub('Adamawa', 'Modibbo Adama University Teaching Hospital', 'Yola', 'Yola, Adamawa State', null),
    pub('Taraba', 'Federal Medical Centre, Jalingo', 'Jalingo', 'Jalingo, Taraba State', null, 'Federal medical centre'),
    pub('Yobe', 'Federal Medical Centre, Nguru', 'Nguru', 'Nguru, Yobe State', null, 'Federal medical centre'),
    pub('Yobe', 'Yobe State University Teaching Hospital', 'Damaturu', 'Damaturu, Yobe State', null)
  ];

  H.forEach(function (h, i) { h.id = 'ng-' + i; });

  window.EZRA_NG = {
    states: STATES,
    zones: ZONES,
    hospitals: H,
    updated: 'November 2026'
  };
})();
