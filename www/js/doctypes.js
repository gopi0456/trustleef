// Document types. Each one gets its own "Validate your … PDF signature" page.
//
// mark — how much this type has been exercised (the cryptographic check is identical for every type):
//   'tested'   ✓ checked end-to-end with a real document in TrustLeaf
//   'expected'   same CCA signature setup — expected to validate (flip to 'tested' once you confirm a real file)
//   'qr'         may be verified by its QR code only — the PDF may carry no digital signature
//   'outside'    may be signed under the state's own scheme, outside the CCA hierarchy — no tick
// match — pattern tested against the signer certificate (CN/O/OU), Reason and Location to recognise the type.

const NEVER = /$^/;

const GENERIC_SECTIONS = (d) => [
  { t: 'What the signature proves', h: `<p>A valid signature proves two things: the PDF has not changed by even one byte since ${d.issuer} signed it, and the signing certificate chains up to India's Root Certifying Authority (CCA). It does not prove that the person handing you the file is the person named in it.</p>` },
  { t: 'The password', h: `<p>${d.password ? d.password : 'Most copies of this document are not password-protected. If yours asks for one, the portal\'s download page says which details form the password.'} TrustLeaf uses the password only on this phone, to open the file.</p>` },
  { t: 'When it fails the check', h: `<ul><li><b>Re-saved or edited:</b> printing to PDF, compressing, merging or annotating rewrites the file and breaks the signature. Download it again from ${d.source || 'the portal'}.</li><li><b>Scan or photo:</b> a scanned copy has no digital signature at all.</li><li><b>Wrong password:</b> check capitals and the date format.</li></ul>` },
];

const T = (o) => ({ mark: 'expected', group: 'Central government', match: NEVER, ...o });

export const DOC_TYPES = [
  /* ---------------- Central government ---------------- */
  T({
    id: 'eaadhaar', name: 'e-Aadhaar', mark: 'tested', featured: true, issuer: 'Unique Identification Authority of India (UIDAI)',
    source: 'UIDAI (myaadhaar.uidai.gov.in)', site: 'https://myaadhaar.uidai.gov.in', match: /UIDAI|UNIQUE IDENTIFICATION AUTHORITY/i,
    password: 'The password is the first four letters of your name in CAPITALS followed by your year of birth — for example Priya, born 1998 → PRIY1998.',
    tip: 'Password: first 4 letters of your name in capitals + year of birth (e.g. PRIY1998).',
    about: 'e-Aadhaar is the electronic copy of your Aadhaar letter. UIDAI signs every download, so a valid signature shows the file came from UIDAI and has not been changed since. Adobe Reader often shows a yellow “?” (Validity Unknown) only because it does not trust India\'s CCA root by default — TrustLeaf checks the full chain and gives you a verified copy with a green tick.',
    sections: [
      { t: 'Can the “?” on an e-Aadhaar be removed?', h: '<p>Not from the original file — changing the file breaks the signature. Keep the original download as your record. For reading, printing or sharing, use TrustLeaf\'s <b>verified copy</b>: the same document with “Signature valid” and a green tick in the signature box.</p>' },
      { t: 'What UIDAI signs — and what the signature does not tell you', h: '<p>The signature proves the PDF is exactly what UIDAI issued. It does not prove that the person presenting it is the Aadhaar holder. Masked and regular e-Aadhaar are signed the same way.</p>' },
      { t: 'The password, and what happens to it', h: '<p>First four letters of the name in CAPITALS + year of birth (YYYY). The password and the file stay on this phone — nothing is uploaded.</p>' },
      { t: 'Signing certificate dates', h: '<p>UIDAI\'s signing certificates have an end date. TrustLeaf checks that the certificate was valid <b>when the file was signed</b>, so an older download can still pass after the certificate itself has expired.</p>' },
      { t: 'The Secure QR code is the stronger identity check', h: '<p>When you accept Aadhaar as proof of identity, scan the Secure QR code with UIDAI\'s own app. It shows the photo and details signed by UIDAI.</p>' },
      { t: 'When an e-Aadhaar fails the check', h: '<ul><li>The file was re-saved, compressed or edited — download it again from myAadhaar.</li><li>Wrong password — check capitals and the 4-digit year.</li><li>It is a scan or photo — scans carry no digital signature.</li></ul>' },
    ],
  }),
  T({
    id: 'epan', name: 'e-PAN', featured: true, issuer: 'Income Tax Department', source: 'Income Tax e-Filing, Protean or UTIITSL',
    site: 'https://www.incometax.gov.in', match: /INCOME TAX|NSDL E-?GOV|PROTEAN|UTIITSL|UTI INFRASTRUCTURE/i,
    password: 'The password is usually your date of birth as DDMMYYYY; for companies, firms and trusts it is the date of incorporation or formation.',
    tip: 'Password: date of birth as DDMMYYYY (date of incorporation for entities).',
    about: 'An e-PAN is a digitally signed, password-protected PDF of your PAN card. Like e-Aadhaar it often shows Adobe\'s yellow “?”. TrustLeaf opens it with your password, checks the signature and gives you a verified copy with a green tick.',
    sections: [
      { t: 'The password, and which one it is', h: '<p>Individuals: date of birth as <b>DDMMYYYY</b>. Companies, firms and trusts: date of incorporation or formation in the same format. If it is refused, check which date the PAN was registered with.</p>' },
      { t: 'e-PAN is a full PAN', h: '<p>An e-PAN is as valid as the plastic card and carries a QR code for verification. The yellow “?” in Adobe is only about trust settings, not about the PAN.</p>' },
      { t: 'Where it gets submitted, and what is actually checked', h: '<p>Bank and demat KYC, property registration, employers. The Income Tax Department\'s PAN verification is the authoritative check of the PAN itself; the signature check proves the file is unaltered since it was issued.</p>' },
    ],
  }),
  T({ id: 'digilocker', name: 'DigiLocker documents (DL, RC, marksheets)', issuer: 'the issuing department via DigiLocker', source: 'the DigiLocker app or website', site: 'https://www.digilocker.gov.in', match: /DIGILOCKER|DIGITAL INDIA CORPORATION/i, about: 'Documents pulled into DigiLocker carry the issuing department\'s signature. Download the PDF from DigiLocker and check it here.' }),
  T({ id: 'gst', name: 'GST registration certificate', featured: true, issuer: 'GSTN', source: 'the GST portal', site: 'https://www.gst.gov.in', match: /GOODS AND SERVICES TAX|\bGSTN\b/i, about: 'The GST registration certificate (REG-06) downloaded from the GST portal is digitally signed.' }),
  T({ id: 'epic', name: 'e-EPIC voter ID', issuer: 'Election Commission of India', source: 'the Voters\' Service Portal', site: 'https://voters.eci.gov.in', match: /ELECTION COMMISSION/i, about: 'The downloadable, digitally signed version of your voter ID card.' }),
  T({ id: 'crs', name: 'CRS birth / death certificate', issuer: 'Civil Registration System (Registrar General of India)', source: 'the CRS portal (dc.crsorgi.gov.in)', site: 'https://dc.crsorgi.gov.in', match: /CIVIL REGISTRATION|REGISTRAR GENERAL/i, about: 'Birth and death certificates issued through the national Civil Registration System.' }),
  T({ id: 'form16', name: 'Form 16', featured: true, issuer: 'your employer (via TRACES)', source: 'your employer / TRACES', site: 'https://www.tdscpc.gov.in', about: 'Form 16 is signed by your employer\'s authorised signatory, usually with a Class 3 DSC.' }),
  T({ id: 'itr', name: 'ITR-V acknowledgement', featured: true, issuer: 'Income Tax Department (CPC)', source: 'the Income Tax e-filing portal', site: 'https://www.incometax.gov.in', match: /CENTRALIZED PROCESSING|\bCPC\b|TRACES/i, about: 'The ITR-V acknowledgement downloaded after filing your return.', password: 'The password is usually your PAN in lower case followed by your date of birth as DDMMYYYY.' }),
  T({ id: 'udyam', name: 'Udyam / MSME certificate', issuer: 'Ministry of MSME', source: 'the Udyam portal', site: 'https://udyamregistration.gov.in', match: /MICRO,? SMALL|UDYAM|\bMSME\b/i, about: 'The Udyam registration certificate for micro, small and medium enterprises.' }),
  T({ id: 'ecourts', name: 'eCourts order / judgment', issuer: 'the court that passed it', source: 'eCourts services', site: 'https://ecourts.gov.in', about: 'Orders and judgments downloaded from eCourts are often digitally signed by the court.' }),
  T({ id: 'cowin', name: 'CoWIN vaccination certificate', issuer: 'Ministry of Health & Family Welfare', source: 'CoWIN / DigiLocker', site: 'https://www.cowin.gov.in', match: /HEALTH AND FAMILY WELFARE|COWIN/i, about: 'The COVID-19 vaccination certificate.' }),
  T({ id: 'epfo', name: 'EPFO passbook / UAN documents', issuer: 'EPFO', source: 'the EPFO member portal / UMANG', site: 'https://www.epfindia.gov.in', match: /PROVIDENT FUND|\bEPFO\b/i, about: 'Provident fund passbooks and certificates.' }),
  T({ id: 'mca', name: 'MCA / ROC filings', issuer: 'Ministry of Corporate Affairs', source: 'the MCA portal', site: 'https://www.mca.gov.in', match: /CORPORATE AFFAIRS|REGISTRAR OF COMPANIES/i, about: 'Company incorporation certificates and filings.' }),
  T({ id: 'vahan', name: 'Vahan / Sarathi (RC, driving licence)', issuer: 'MoRTH (NIC)', source: 'Parivahan / DigiLocker', site: 'https://parivahan.gov.in', match: /ROAD TRANSPORT|VAHAN|SARATHI|PARIVAHAN/i, about: 'Registration certificates and driving licences.' }),
  T({ id: 'mh-board', name: 'Maharashtra Board SSC / HSC marksheet', issuer: 'Maharashtra State Board', source: 'DigiLocker', site: 'https://www.digilocker.gov.in', match: /MAHARASHTRA STATE BOARD/i, about: 'SSC and HSC marksheets of the Maharashtra State Board.' }),
  T({ id: 'cbse', name: 'CBSE marksheet / certificate', issuer: 'CBSE', source: 'DigiLocker (CBSE)', site: 'https://www.cbse.gov.in', match: /CENTRAL BOARD OF SECONDARY|\bCBSE\b/i, about: 'Marksheets and passing certificates issued by CBSE.' }),
  T({ id: 'ration', name: 'Ration card (every state)', issuer: 'the state food & civil supplies department', source: 'your state\'s PDS portal', site: 'https://nfsa.gov.in', match: /CIVIL SUPPLIES|PUBLIC DISTRIBUTION/i, about: 'Digitally signed ration card copies from state PDS portals.' }),

  /* ---------------- Tamil Nadu ---------------- */
  T({ id: 'tn-edistrict', name: 'Tamil Nadu e-District certificate', group: 'Tamil Nadu e-District', issuer: 'Revenue Department, Tamil Nadu', source: 'TN e-Sevai', site: 'https://www.tnesevai.tn.gov.in', match: /TAMIL ?NADU|TNEGA|E-?SEVAI/i, about: 'Certificates issued by Tamil Nadu revenue offices through e-Sevai are signed by the issuing officer.' }),
  ...[
    ['tn-birth', 'TN birth certificate', true], ['tn-death', 'TN death certificate'], ['tn-community', 'TN community certificate', true],
    ['tn-income', 'TN income certificate'], ['tn-nativity', 'TN nativity certificate'], ['tn-residence', 'TN residence certificate'],
    ['tn-first-graduate', 'TN first graduate certificate'], ['tn-legal-heir', 'TN legal heir certificate'], ['tn-obc', 'TN OBC certificate'],
    ['tn-solvency', 'TN solvency certificate'], ['tn-widow', 'TN widow certificate'], ['tn-unmarried', 'TN unmarried certificate'],
    ['tn-agri-income', 'TN agricultural income certificate'], ['tn-small-farmer', 'TN small / marginal farmer certificate'],
    ['tn-intercaste', 'TN inter-caste marriage certificate'], ['tn-building-plan', 'TN building plan approval'],
  ].map(([id, name, featured]) => T({ id, name, featured, group: 'Tamil Nadu e-District', issuer: 'Revenue Department, Tamil Nadu', source: 'TN e-Sevai', site: 'https://www.tnesevai.tn.gov.in', about: `The ${name.replace('TN ', '')} issued through Tamil Nadu's e-Sevai is digitally signed by the issuing revenue officer.` })),
  T({ id: 'tn-ec', name: 'Encumbrance certificate (EC)', group: 'Other Tamil Nadu portals', issuer: 'Registration Department, Tamil Nadu', source: 'TNREGINET', site: 'https://tnreginet.gov.in', about: 'The encumbrance certificate from TNREGINET.' }),
  T({ id: 'tn-marriage', name: 'TN marriage certificate', group: 'Other Tamil Nadu portals', issuer: 'Registration Department, Tamil Nadu', source: 'TNREGINET', site: 'https://tnreginet.gov.in', about: 'Marriage certificates registered in Tamil Nadu.' }),
  T({ id: 'tn-patta', name: 'Patta / Chitta', mark: 'qr', featured: true, group: 'Other Tamil Nadu portals', issuer: 'Revenue Department, Tamil Nadu', source: 'eservices.tn.gov.in', site: 'https://eservices.tn.gov.in', about: 'Patta / Chitta extracts may be verified by their QR code or reference number rather than a digital signature. TrustLeaf tells you if the PDF carries no signature.' }),
  T({ id: 'tn-ration', name: 'TNPDS ration card', group: 'Other Tamil Nadu portals', issuer: 'Civil Supplies, Tamil Nadu', source: 'TNPDS', site: 'https://www.tnpds.gov.in', about: 'Smart ration card copies from TNPDS.' }),

  /* ---------------- States & UTs ---------------- */
  ...[
    ['an', 'Andaman & Nicobar e-District'], ['ap-meeseva', 'Andhra Pradesh MeeSeva', 'https://ap.meeseva.gov.in', /ANDHRA PRADESH|MEESEVA/i],
    ['ar', 'Arunachal eServices'], ['as', 'Assam Sewa Setu'], ['br', 'Bihar RTPS'], ['ch', 'Chandigarh e-District'], ['cg', 'Chhattisgarh Sewa Setu'],
    ['dnh', 'Dadra & Nagar Haveli and Daman & Diu'], ['dl-edistrict', 'Delhi e-District', 'https://edistrict.delhigovt.nic.in', /\bDELHI\b/i],
    ['ga', 'Goa Online'], ['gj-digital', 'Digital Gujarat', 'https://www.digitalgujarat.gov.in', /GUJARAT/i, true],
    ['hr', 'Haryana Antyodaya-SARAL'], ['hp', 'Himachal Pradesh HimSeva'], ['jk', 'Jammu & Kashmir Jan Sugam'], ['jh', 'Jharkhand JharSewa'],
    ['ka-nadakacheri', 'Karnataka Nadakacheri / Seva Sindhu', 'https://nadakacheri.karnataka.gov.in', /KARNATAKA|NADAKACHERI|ATALJI/i],
    ['kl-edistrict', 'Kerala e-District', 'https://edistrict.kerala.gov.in', /KERALA/i], ['la', 'Ladakh domicile certificate'], ['ld', 'Lakshadweep e-District'],
    ['mp', 'Madhya Pradesh Lok Seva'], ['mh-aaplesarkar', 'Maharashtra Aaple Sarkar', 'https://aaplesarkar.mahaonline.gov.in', /MAHARASHTRA|AAPLE ?SARKAR|MAHAONLINE/i],
    ['mn', 'Manipur e-District'], ['ml', 'Meghalaya e-District'], ['mz', 'Mizoram DC Online'], ['nl', 'Nagaland State Portal'], ['od', 'Odisha e-District'],
    ['py', 'Puducherry e-District'], ['pb-sewa', 'Punjab e-Sewa', 'https://connect.punjab.gov.in', /PUNJAB/i],
    ['rj-emitra', 'Rajasthan e-Mitra', 'https://emitra.rajasthan.gov.in', /RAJASTHAN|RISL|E-?MITRA/i, true, 'outside'],
    ['sk', 'Sikkim SSO'], ['ts-meeseva', 'Telangana MeeSeva', 'https://ts.meeseva.telangana.gov.in', /TELANGANA/i], ['tr', 'Tripura e-District'],
    ['up-edistrict', 'Uttar Pradesh e-District', 'https://edistrict.up.gov.in', /UTTAR PRADESH|EDISTRICTUP/i], ['uk', 'Uttarakhand Apuni Sarkar'],
    ['wb-edistrict', 'West Bengal e-District', 'https://edistrict.wb.gov.in', /WEST BENGAL/i],
  ].map(([id, name, site, match, featured, mark]) => T({
    id, name, site, featured, mark: mark || 'expected', group: 'States & UTs', match: match || NEVER,
    issuer: `the issuing office (${name})`,
    source: name, about: mark === 'outside'
      ? `${name} documents may be signed under the state's own scheme, outside the CCA hierarchy, so they may not get a green tick here even when genuine. Use the portal's own verification (reference number or QR) to confirm them.`
      : `Certificates issued through ${name} are digitally signed by the issuing officer.`,
  })),

  /* ---------------- Any signed document ---------------- */
  T({ id: 'esign', name: 'Aadhaar eSign (any document)', group: 'Signatures', issuer: 'an eSign service provider', source: 'the service you signed through', site: 'https://cca.gov.in', match: /ESIGN|AADHAAR-ESIGN/i, about: 'A document signed with Aadhaar-based eSign. eSign certificates are short-lived (about 30 minutes), so the signing time decides validity.' }),
  T({ id: 'dsc', name: 'Class 3 DSC (any document)', group: 'Signatures', issuer: 'a licensed CA', source: 'the signer', site: 'https://cca.gov.in', about: 'A document signed with a Class 3 Digital Signature Certificate from a licensed Certifying Authority.' }),
];

for (const d of DOC_TYPES) {
  d.sections = d.sections || GENERIC_SECTIONS(d);
  d.portal = d.portal || d.source;
}

export const MARKS = {
  tested: { label: 'Checked end-to-end with a real document in TrustLeaf', cls: 'm-tested' },
  expected: { label: 'Same signature setup — expected to validate, real-sample check pending', cls: 'm-expected' },
  qr: { label: 'May be QR-verified only — TrustLeaf tells you if the PDF carries no signature', cls: 'm-qr' },
  outside: { label: 'May be signed under the state\'s own scheme, outside the CCA hierarchy — no tick; the page says where to check', cls: 'm-outside' },
};

export const DOC_GROUPS = ['Central government', 'Tamil Nadu e-District', 'Other Tamil Nadu portals', 'States & UTs', 'Signatures'];

export function detectDocType(sig) {
  if (!sig || !sig.signer) return null;
  const hay = [sig.signer.subject, sig.signer.org, sig.reason, sig.location, sig.name].join(' | ');
  return DOC_TYPES.find((d) => d.match.test(hay)) || DOC_TYPES.find((d) => d.id === 'dsc');
}
