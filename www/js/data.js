// Reference data. Patterns are matched against the signer's certificate (CN / O / OU) and the signature's /Reason.
// Edit freely — this is a starting set, not an official register.

export { DOC_TYPES, MARKS, DOC_GROUPS, detectDocType } from './doctypes.js';

export const ISSUERS = [
  { name: 'Unique Identification Authority of India (UIDAI)', site: 'https://uidai.gov.in', docs: 'e-Aadhaar' },
  { name: 'Income Tax Department', site: 'https://www.incometax.gov.in', docs: 'e-PAN, ITR-V' },
  { name: 'Protean eGov Technologies (formerly NSDL e-Gov)', site: 'https://www.protean-tinpan.com', docs: 'e-PAN' },
  { name: 'UTI Infrastructure Technology and Services (UTIITSL)', site: 'https://www.pan.utiitsl.com', docs: 'e-PAN' },
  { name: 'Digital India Corporation — DigiLocker', site: 'https://www.digilocker.gov.in', docs: 'Issued documents' },
  { name: 'Election Commission of India', site: 'https://voters.eci.gov.in', docs: 'e-EPIC' },
  { name: 'Central Board of Secondary Education', site: 'https://www.cbse.gov.in', docs: 'Marksheets, certificates' },
  { name: 'Goods and Services Tax Network', site: 'https://www.gst.gov.in', docs: 'Registration certificates' },
  { name: 'Ministry of Corporate Affairs', site: 'https://www.mca.gov.in', docs: 'Company filings' },
  { name: 'Employees\' Provident Fund Organisation', site: 'https://www.epfindia.gov.in', docs: 'Passbooks, certificates' },
  { name: 'Ministry of Road Transport & Highways (Parivahan)', site: 'https://parivahan.gov.in', docs: 'RC, Driving licence' },
  { name: 'Revenue Department, Tamil Nadu (TNeGA)', site: 'https://www.tnesevai.tn.gov.in', docs: 'Community, income, nativity certificates' },
  { name: 'Revenue Department, Karnataka (Nadakacheri)', site: 'https://nadakacheri.karnataka.gov.in', docs: 'Caste, income certificates' },
  { name: 'Government of Maharashtra (Aaple Sarkar)', site: 'https://aaplesarkar.mahaonline.gov.in', docs: 'Domicile, income certificates' },
  { name: 'Government of Uttar Pradesh (e-District)', site: 'https://edistrict.up.gov.in', docs: 'Caste, income, domicile' },
  { name: 'Government of Kerala (e-District)', site: 'https://edistrict.kerala.gov.in', docs: 'Revenue certificates' },
  { name: 'Government of Andhra Pradesh (MeeSeva)', site: 'https://ap.meeseva.gov.in', docs: 'Revenue certificates' },
  { name: 'Government of Telangana (MeeSeva)', site: 'https://ts.meeseva.telangana.gov.in', docs: 'Revenue certificates' },
  { name: 'Government of Rajasthan (e-Mitra)', site: 'https://emitra.rajasthan.gov.in', docs: 'Certificates' },
  { name: 'Government of West Bengal (e-District)', site: 'https://edistrict.wb.gov.in', docs: 'Certificates' },
];

export const CAS = [
  { name: 'Controller of Certifying Authorities — Root CA of India', note: 'Trust anchor (CCA India 2022 is current; 2014/2015 expired).', site: 'https://cca.gov.in/root_certificate.html', root: true },
  { name: 'National Informatics Centre (NIC CA)', site: 'https://nicca.nic.in' },
  { name: 'IDRBT CA', site: 'https://idrbtca.org.in' },
  { name: 'eMudhra', site: 'https://www.emudhra.com' },
  { name: 'Capricorn Identity Services', site: 'https://www.certificate.digital' },
  { name: '(n)Code Solutions', site: 'https://www.ncodesolutions.com' },
  { name: 'Sify Technologies (SafeScrypt)', site: 'https://www.safescrypt.com' },
  { name: 'Protean eGov Technologies', site: 'https://www.protean-tinpan.com' },
  { name: 'C-DAC', site: 'https://www.cdac.in' },
  { name: 'Verasys Technologies', site: 'https://www.vsign.in' },
  { name: 'Pantasign', site: 'https://www.pantasign.com' },
  { name: 'XtraTrust DigiSign', site: 'https://xtratrust.com' },
  { name: 'IDSign', site: 'https://www.idsignca.com' },
  { name: 'RajComp Info Services (RISL)', site: 'https://risl.rajasthan.gov.in' },
  { name: 'Indian Army / Navy / Air Force CAs', note: 'Closed user group CAs.' },
];

export const GUIDES = [
  {
    id: 'results', title: 'Reading a verification result', mins: 3,
    body: `
<p>Every signature gets five checks. A document is shown as <b>valid</b> only when all five pass.</p>
<h4>1 · File unchanged since signing</h4><p>The app hashes exactly the bytes the signer protected and compares them with the hash inside the signature, then checks the signer's cryptographic signature with their public key. A single changed byte fails this check.</p>
<h4>2 · Signature covers the whole document</h4><p>A PDF can be extended after signing (comments, form fills, extra pages). This check confirms nothing was appended after the last signature.</p>
<h4>3 · Chain reaches the CCA India root</h4><p>The signer's certificate must be issued by a CA that is itself certified by the Root Certifying Authority of India. The chain shown under each result lists every link.</p>
<h4>4 · Signed while the certificate was valid</h4><p>Certificates have a start and end date. The signing time comes from a trusted timestamp when one is present, otherwise from the signer's own clock.</p>
<h4>5 · Not revoked</h4><p>The app downloads the CA's revocation list (CRL) and makes sure the certificate isn't on it. This needs an internet connection.</p>`,
  },
  {
    id: 'resave', title: 'Why "re-saving" breaks a signed PDF', mins: 2,
    body: `
<p>A signature protects a precise sequence of bytes. When an app "prints to PDF", compresses, merges, rotates or re-saves a file, it rewrites those bytes — even if the page looks identical.</p>
<p>The result is a new, <b>unsigned</b> file. Validators will report the signature as missing or broken, and offices that rely on signatures can't accept it.</p>
<ul><li>Share the original file you downloaded from the portal.</li><li>If a portal needs a smaller file, compress a copy and keep the original as the signed record.</li><li>TrustLeaf's compressor warns you before it removes a signature.</li></ul>`,
  },
  {
    id: 'cca', title: 'India\'s trust chain in one picture', mins: 3,
    body: `
<p>India's PKI is set up under the IT Act, 2000. At the top is the <b>Root Certifying Authority of India</b> (run by the Controller of Certifying Authorities, CCA). Below it are <b>licensed CAs</b> such as eMudhra, Capricorn, NIC and others; they in turn may run sub-CAs, and those issue certificates to people, departments and document-signing servers.</p>
<p>A government PDF is trustworthy when its signer's certificate links, step by step, up to a current CCA root — today that is <b>CCA India 2022</b>.</p>
<p>Download root certificates only from <b>cca.gov.in</b>. CCA also offers out-of-band thumbprint verification by email (verifyroot at cca.gov.in).</p>`,
  },
  {
    id: 'policy', title: 'An acceptance policy for offices', mins: 4,
    body: `
<p>A simple, defensible rule for accepting digitally signed certificates:</p>
<ol><li>Accept the <b>original PDF</b> as received from the issuing portal or DigiLocker — not a scan, print or screenshot.</li>
<li>Run it through a validator. Accept only when all checks pass, including revocation.</li>
<li>Record the file's SHA-256 hash and the verification time on your file note.</li>
<li>Printed "verified copies" are a convenience for reading. The signed PDF remains the record.</li>
<li>If a check fails, ask the applicant to re-download the document from the portal rather than rejecting outright — many failures come from re-saving.</li></ol>`,
  },
  {
    id: 'adobe', title: 'Fixing Adobe\'s "Validity Unknown"', mins: 2,
    body: `
<p>Adobe Acrobat ships with its own trust list, which doesn't include India's CCA root. So it shows a yellow question mark even when the signature is perfectly valid.</p>
<ol><li>Download the CCA India 2022 root certificate from cca.gov.in.</li>
<li>In Acrobat: <i>Edit → Preferences → Signatures → Identities & Trusted Certificates → More → Trusted Certificates → Import</i>.</li>
<li>Select the certificate, click <i>Edit Trust</i> and tick <i>Use this certificate as a trusted root</i>.</li>
<li>Re-open the PDF. The signature should now show a green tick.</li></ol>`,
  },
];

// Exam presets — values change between notifications: always confirm with the current official notice.
export const EXAM_PRESETS = [
  { id: 'custom', name: 'Custom', photo: { w: 200, h: 230, min: 20, max: 50 }, sign: { w: 140, h: 60, min: 10, max: 20 } },
  { id: 'ibps', name: 'IBPS / SBI', photo: { w: 200, h: 230, min: 20, max: 50 }, sign: { w: 140, h: 60, min: 10, max: 20 } },
  { id: 'ssc', name: 'SSC', photo: { w: 413, h: 531, min: 20, max: 50 }, sign: { w: 236, h: 118, min: 10, max: 20 }, dateStrip: true },
  { id: 'upsc', name: 'UPSC', photo: { w: 550, h: 550, min: 20, max: 300 }, sign: { w: 550, h: 350, min: 20, max: 300 }, dateStrip: true },
  { id: 'neet', name: 'NEET (NTA)', photo: { w: 413, h: 531, min: 10, max: 200 }, sign: { w: 300, h: 120, min: 4, max: 30 } },
  { id: 'tnpsc', name: 'TNPSC', photo: { w: 413, h: 531, min: 20, max: 50 }, sign: { w: 300, h: 120, min: 10, max: 20 } },
  { id: 'rrb', name: 'RRB', photo: { w: 320, h: 240, min: 30, max: 70 }, sign: { w: 140, h: 60, min: 30, max: 70 } },
];

export const PHOTO_SIZES = [
  { id: 'in-passport', name: 'Indian passport · 35×45 mm', w: 35, h: 45, unit: 'mm' },
  { id: 'visa-2in', name: 'US visa · 2×2 in', w: 2, h: 2, unit: 'in' },
  { id: 'stamp', name: 'Stamp size · 20×25 mm', w: 20, h: 25, unit: 'mm' },
  { id: 'pan', name: 'PAN card · 25×35 mm', w: 25, h: 35, unit: 'mm' },
  { id: 'schengen', name: 'Schengen · 35×45 mm', w: 35, h: 45, unit: 'mm' },
];

export const CHANGELOG = [
<<<<<<< HEAD
  { v: '1.9.1', date: '2026-12-04', notes: 'Normal users no longer download roots from cca.gov.in: they receive the roots the admin shares, automatically. If none are published yet they see a Load certificates button instead.' },
  { v: '1.9.0', date: '2026-12-04', notes: 'Root certificates now sync: the admin imports or downloads a root once, shares it, and every phone receives it automatically when the app opens. The existing download and import options stay.' },
  { v: '1.8.3', date: '2026-12-04', notes: 'Trust store: normal users now see the root certificates (name, issuer, validity, current or expired) without fingerprints or import/download/remove buttons. The admin keeps full control.' },
  { v: '1.8.2', date: '2026-12-04', notes: 'Trust store: Download from cca.gov.in now fetches every official CCA India root (2022, 2022 SPL, 2015 SPL, 2014, 2011, 2007, 2002) and says which ones could not be downloaded.' },
=======
>>>>>>> fea6959e5ff63fa5aae5e1f6ad381e1ca0ea9533
  { v: '1.8.1', date: '2026-12-03', notes: 'Activity lists (by menu, by document type, recent) and the More page lists now fold open and closed. Saving: pick or create a folder inside Documents/TrustLeaf (existing folders are suggested as you type); scanned PDFs get a default name doc_ plus a random number that changes after each PDF.' },
  { v: '1.8.0', date: '2026-12-03', notes: 'Usage is now counted online. More shows the totals for all users (documents checked, passed, by document type and by menu). Each user sees their own activity in Profile, and the admin sees every user\'s counts and history in the user panel.' },
  { v: '1.7.4', date: '2026-12-03', notes: 'Scan documents: each file is now one row with its name above and its pages scrolling sideways, so a long PDF no longer fills the screen. The page total stays at the top. Move, add, rotate or delete any page; move or remove a whole row.' },
  { v: '1.7.3', date: '2026-12-03', notes: 'Scan documents: every page of an added PDF is now its own card. Move any page to any place, remove single pages, rotate pages, add new photos or PDFs in the middle (tap + on a page), and move or remove a whole file with the Files list above the pages.' },
  { v: '1.7.2', date: '2026-12-03', notes: 'Admin panel: upload the new APK straight from the panel (no Supabase dashboard needed). Tick boxes per user for every menu, plus After expiry so chosen menus stay open when the period ends, and buttons to give or remove a menu for all users at once.' },
  { v: '1.7.1', date: '2026-12-03', notes: 'Users no longer see an expiry countdown; the popular tools simply switch off when the period ends. New Contact admin box in Profile (and on the access-ended page) with replies; the admin panel has a Messages tab. Project address and key are no longer plain text in the app, and the admin password is stored only as a hash.' },
  { v: '1.7.0', date: '2026-12-03', notes: 'Sign in and create account. New accounts get 1 month of the popular tools, then they close. Admin panel: manage users, change passwords, extend or end access, switch menus on or off per user, and publish app updates that users download from their Profile page.' },
  { v: '1.6.3', date: '2026-12-02', notes: 'Photo editor: while typing, the tools sit just above the keyboard and the photo moves to the top so you can see your text. Popping the tools out brings the photo to the top. The page scrolls again when your finger is on the tool card.' },
  { v: '1.6.2', date: '2026-12-02', notes: 'Photo editor: selecting a layer shows only that layer\'s tools (tap the bar for all layers). Pop-up tools can be resized from the corner and scroll inside. 46 more fonts — Telugu, typewriter, handwriting and display — with search; they download once when first used. Text size with − / + or type a number. Smoother scrolling.' },
  { v: '1.6.1', date: '2026-12-02', notes: 'Photo editor: the photo now stays pinned at the top while the tools scroll underneath it. Tools are docked under the photo by default; tap ⧉ to pop them out as a floating box you can drag, ⤓ to dock them again.' },
  { v: '1.6.0', date: '2026-12-02', notes: 'Photo editor: tools open in a pop-up you can drag, minimise or close, so the photo stays visible. Selected layer (text, copied area, Clone, Pattern) gets a bold gold frame around its visible pixels. Add text, then tap where it should go. Fonts in a drop-down showing your own text. Open a PDF page in the editor and save back as PDF at the original page size.' },
  { v: '1.5.0', date: '2026-12-02', notes: 'Photo editor: 12 fonts (9 bundled, work offline). Clone brush (like Clone Stamp) and Pattern stamp, each painting into its own layer. Layers list no longer overflows with long or non-English names.' },
  { v: '1.4.1', date: '2026-12-01', notes: 'Photo editor: selection box resizes from all four sides and corners; copied areas land clearly offset and can be dragged from anywhere while selected; colour dropper for brush and text.' },
  { v: '1.4.0', date: '2026-12-01', notes: 'Photo editor layers: duplicate text, copy or cut any area and drag it like text, resize / rotate / fade / flip / merge, reorder and hide layers. Save in grayscale or black & white, and as PDF. Better black & white clean-up.' },
  { v: '1.3.1', date: '2026-12-01', notes: 'Photo editor: open cards fold away after loading; tools panel can be hidden for a bigger photo; pinch / − + zoom that stays while drawing, cropping and dragging text.' },
  { v: '1.3.0', date: '2026-12-01', notes: 'New Photo editor: crop with ratios, straighten, rotate, flip, 8 adjustments, 10 filters, auto fix, clean document, remove background, draw, text, undo/redo, save as JPG/PNG/WebP.' },
  { v: '1.2.0', date: '2026-12-01', notes: 'Home is now Popular tools. New Scan documents tool (multi-page scan, add PDFs, reorder, compress). More shows TrustLeaf in numbers and per-document results.' },
  { v: '1.1.1', date: '2026-12-01', notes: 'Fixed cards stretching when tapped. The app no longer zooms; the document opens in a pop-up viewer with zoom in / out, fit and close.' },
  { v: '1.1.0', date: '2026-12-01', notes: 'Password asked before checking starts. Zoomable verified view (pinch, double-tap, − / +, full screen). Tick drawn in the same layer as the original “?”, so all text sits on top. Screen fits the phone; bottom menu stays fixed. Sliding menu pill, ripples, shine and smoother animations.' },
  { v: '1.0.9', date: '2026-12-01', notes: 'Documents section and per-document validate pages (75 types). Animated step-by-step progress, new result card, Download button (saves to Download/TrustLeaf). Tick sits behind the text, starting at "valid".' },
  { v: '1.0.8', date: '2026-11-30', notes: 'Verified copy is now the original PDF at full quality (sharp, selectable text, no password) instead of page images. "Signature valid" in serif and an Adobe-style green tick on top of the signer text, matching SignValid.' },
  { v: '1.0.7', date: '2026-11-30', notes: 'Green tick is centred on the signature text (behind the letters) in verified copies.' },
  { v: '1.0.6', date: '2026-11-30', notes: 'Verified copy keeps the original signature box untouched — only "Signature Not Verified" becomes "Signature valid" and the yellow "?" becomes a green tick behind the text, exactly like Adobe/SignValid.' },
  { v: '1.0.5', date: '2026-11-30', notes: 'Adobe-style green tick (solid, outlined, with shadow) centred over the signature text in verified copies.' },
  { v: '1.0.4', date: '2026-11-30', notes: 'Verified copy now repaints the PDF\'s own signature box as "Signature valid" with a green tick, signer and IST date. Signing date, reason and location are read from password-protected PDFs (e-Aadhaar).' },
  { v: '1.0.3', date: '2026-11-30', notes: 'Asks for the password right after you pick a locked PDF and shows page 1. Faster, more reliable revocation checks. Roots download automatically from cca.gov.in. New CL icon.' },
  { v: '1.0.0', date: '2026-11-30', notes: 'First release: PDF signature validation against the CCA India chain, verified display copies, batch reports, 11 document tools.' },
];
