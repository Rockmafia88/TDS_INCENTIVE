
import { google } from 'googleapis';
import {
  timingSafeEqual,
  createHash,
  createPrivateKey
} from 'node:crypto';

// ==========================================
// CONFIGURATION
// ==========================================

const spreadsheetId =
  '1Clm7lgMNR14gL5PcYSOWwj55ykoEvw0GzzGZADSZDiM';

const sheetId = 1884525907;
const tab = 'intensive_Onground';
const rateTab = 'เงื่อนไข Insentive';

const names = [
  'ร็อค',
  'ปั้น',
  'แบงค์',
  'โด่ง',
  'เชษ',
  'วิก',
  'หยก',
  'ไผ่',
  'มาร์ค',
  'X',
  'เปค'
];

const types = [
  'กทม',
  'ต่างจังหวัด',
  'วันเดินทาง',
  'วัน Standby'
];

// ==========================================
// HELPER FUNCTIONS
// ==========================================

const hash = s =>
  createHash('sha256').update(s).digest();

const normalize = s =>
  String(s ?? '').trim().normalize('NFC');

const str = s => ({
  userEnteredValue: {
    stringValue: s
  }
});

const num = n => ({
  userEnteredValue: {
    numberValue: n
  }
});

const formula = s => ({
  userEnteredValue: {
    formulaValue: s
  }
});

function serial(d) {
  if (
    typeof d !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(d)
  ) {
    return NaN;
  }

  const t = Date.parse(d + 'T00:00:00Z');

  if (
    !Number.isFinite(t) ||
    new Date(t).toISOString().slice(0, 10) !== d
  ) {
    return NaN;
  }

  return t / 86400000 + 25569;
}

// ==========================================
// PRIVATE KEY NORMALIZATION
// ==========================================

function getPrivateKey() {

  let key = process.env.GOOGLE_PRIVATE_KEY;

  if (!key) {
    throw new Error('GOOGLE_PRIVATE_KEY is missing');
  }

  key = key.trim();

  // Remove accidental surrounding quotes
  if (
    (key.startsWith('"') && key.endsWith('"')) ||
    (key.startsWith("'") && key.endsWith("'"))
  ) {
    key = key.slice(1, -1);
  }

  // Convert escaped newline characters
  key = key
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n')
    .trim();

  if (
    !key.includes('-----BEGIN PRIVATE KEY-----') ||
    !key.includes('-----END PRIVATE KEY-----')
  ) {
    throw new Error('Invalid private key PEM format');
  }

  // Validate key before Google authentication
  createPrivateKey(key);

  return key + '\n';
}

// ==========================================
// GOOGLE AUTHENTICATION
// ==========================================

async function connectGoogleSheets() {

  const email =
    process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL.trim();

  const privateKey = getPrivateKey();

  const auth = new google.auth.JWT({
    email,
    key: privateKey,
    scopes: [
      'https://www.googleapis.com/auth/spreadsheets'
    ]
  });

  console.log('[AUTH] Connecting to Google');

  await auth.authorize();

  console.log('[AUTH] Authentication successful');

  return google.sheets({
    version: 'v4',
    auth
  });
}

// ==========================================
// MAIN API HANDLER
// ==========================================

export default async function handler(req, res) {

  res.setHeader('Cache-Control', 'no-store');

  let stage = 'INITIALIZE';

  // Allow GET and POST only
  if (!['GET', 'POST'].includes(req.method)) {
    return res.status(405).json({
      error: 'Method not allowed'
    });
  }

  // ========================================
  // CHECK ENVIRONMENT VARIABLES
  // ========================================

  const requiredEnv = [
    'APP_PASSWORD',
    'GOOGLE_SERVICE_ACCOUNT_EMAIL',
    'GOOGLE_PRIVATE_KEY'
  ];

  const missing = requiredEnv.filter(
    key => !process.env[key]?.trim()
  );

  if (missing.length) {

    console.error('[CONFIG] Missing:', missing);

    return res.status(503).json({
      error: 'ยังไม่ได้ตั้งค่า Environment Variables'
    });
  }

  // ========================================
  // PASSWORD AUTHENTICATION
  // ========================================

  const supplied = req.headers['x-app-password'];
  const pw = process.env.APP_PASSWORD;

  if (
    typeof supplied !== 'string' ||
    !timingSafeEqual(hash(supplied), hash(pw))
  ) {

    return res.status(401).json({
      error: 'รหัสผ่านไม่ถูกต้อง'
    });
  }

  try {

    // ======================================
    // CONNECT GOOGLE SHEETS
    // ======================================

    stage = 'GOOGLE_AUTH';

    const sheets = await connectGoogleSheets();

    // ======================================
    // READ INCENTIVE CONDITIONS
    // ======================================

    stage = 'READ_INCENTIVE_RATES';

    console.log('[SHEETS] Reading incentive rates');

    const rateResponse =
      await sheets.spreadsheets.values.get({
        spreadsheetId,
        range: `'${rateTab}'!A3:C38`,
        valueRenderOption: 'UNFORMATTED_VALUE'
      });

    const rates = (rateResponse.data.values || [])
      .filter(x =>
        types.includes(x[0]) &&
        typeof x[1] === 'number' &&
        typeof x[2] === 'number' &&
        x[2] >= 0
      )
      .sort((a, b) => a[1] - b[1]);

    if (!rates.length) {
      throw new Error('No valid incentive rates found');
    }

    console.log(
      '[SHEETS] Incentive rates loaded:',
      rates.length
    );

    // ======================================
    // GET: LOAD WEBSITE DATA
    // ======================================

    if (req.method === 'GET') {

      return res.status(200).json({
        names,
        types,
        rates
      });
    }

    // ======================================
    // POST: VALIDATE JOB DATA
    // ======================================

    stage = 'VALIDATE_JOB';

    let b;

    try {
      b = typeof req.body === 'string'
        ? JSON.parse(req.body)
        : req.body || {};
    } catch {
      return res.status(400).json({
        error: 'รูปแบบข้อมูลไม่ถูกต้อง'
      });
    }

    const job = normalize(b.job);
    const type = normalize(b.type);
    const date = serial(b.date);
    const count = b.count;

    const selected = Array.isArray(b.names)
      ? [...new Set(b.names.map(normalize))]
      : [];

    if (
      !job ||
      job.length > 200 ||
      !types.includes(type) ||
      !Number.isInteger(count) ||
      count < 0 ||
      count > 100000 ||
      !Number.isFinite(date) ||
      !selected.length ||
      !selected.every(n => names.includes(n))
    ) {

      return res.status(400).json({
        error: 'ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง'
      });
    }

    // ======================================
    // CALCULATE INCENTIVE
    // ======================================

    stage = 'CALCULATE_INCENTIVE';

    const match = rates
      .filter(x =>
        x[0] === type &&
        x[1] <= count
      )
      .at(-1);

    if (!match) {
      return res.status(422).json({
        error: 'ไม่พบอัตรา Incentive'
      });
    }

    const rate = match[2];

    console.log('[INCENTIVE]', {
      type,
      droneCount: count,
      staffCount: selected.length,
      rate,
      total: rate * selected.length
    });

    // ======================================
    // READ EXISTING DATA
    // ======================================

    stage = 'READ_EXISTING_ROWS';

    const current =
      await sheets.spreadsheets.values.get({
        spreadsheetId,
        range: `'${tab}'!A3:N`,
        valueRenderOption: 'UNFORMATTED_VALUE',
        dateTimeRenderOption: 'SERIAL_NUMBER'
      });

    const rows = current.data.values || [];

    // ======================================
    // CHECK DUPLICATE RECORDS
    // ======================================

    stage = 'CHECK_DUPLICATES';

    const duplicates = selected.filter(name =>
      rows.some(x =>
        normalize(x[0]) === name &&
        Number(x[2]) === date &&
        normalize(x[3]) === job &&
        normalize(x[4]) === type
      )
    );

    if (duplicates.length) {

      return res.status(409).json({
        error:
          'พบรายการซ้ำ: ' +
          duplicates.join(', ') +
          ' (ยังไม่ได้บันทึก)'
      });
    }

    // ======================================
    // FIND LAST EXISTING WORK ROW
    // ======================================

    let last = 2;

    rows.forEach((x, i) => {

      const occupied = [
        0, 1, 2, 3,
        8, 9, 10, 11, 12, 13
      ].some(j =>
        x[j] !== undefined &&
        x[j] !== '' &&
        x[j] !== null
      );

      if (occupied) {
        last = i + 3;
      }
    });

    console.log('[SHEETS] Last work row:', last);

    // ======================================
    // READ SHEET METADATA
    // ======================================

    stage = 'READ_SHEET_METADATA';

    const metadata =
      await sheets.spreadsheets.get({
        spreadsheetId,
        fields:
          'sheets(properties(sheetId,gridProperties(rowCount)))'
      });

    const targetSheet =
      metadata.data.sheets.find(
        s => s.properties.sheetId === sheetId
      );

    const grid =
      targetSheet?.properties?.gridProperties?.rowCount;

    if (!grid || last > grid) {
      throw new Error('Sheet grid mismatch');
    }

    // ======================================
    // INSERT NEW ROWS
    // ======================================

    stage = 'PREPARE_NEW_ROWS';

    const requests = [];

    if (last === grid) {

      requests.push({
        appendDimension: {
          sheetId,
          dimension: 'ROWS',
          length: selected.length
        }
      });

    } else {

      if (last + selected.length > grid) {

        requests.push({
          appendDimension: {
            sheetId,
            dimension: 'ROWS',
            length: last + selected.length - grid
          }
        });
      }

      requests.push({
        insertDimension: {
          range: {
            sheetId,
            dimension: 'ROWS',
            startIndex: last,
            endIndex: last + selected.length
          },
          inheritFromBefore: true
        }
      });
    }

    // ======================================
    // BUILD DATA AND ORIGINAL FORMULAS
    // ======================================

    const data = selected.map((name, i) => {

      const row = last + i + 1;

      const halfFormula =
        `=IF(H${row}="","",H${row}/2)`;

      const fullFormula =
        `=IFERROR(INDEX('${rateTab}'!$C$3:$C$38,` +
        `MAX(FILTER(ROW('${rateTab}'!$B$3:$B$38)` +
        `-ROW('${rateTab}'!$B$3)+1,` +
        `('${rateTab}'!$A$3:$A$38=E${row})*` +
        `('${rateTab}'!$B$3:$B$38<=F${row})))),"")`;

      return {

        values: [

          // A: Name
          str(name),

          // B: Job count (leave blank)
          {},

          // C: Date
          num(date),

          // D: Job name
          str(job),

          // E: Job type
          str(type),

          // F: Drone count
          num(count),

          // G: 50%
          formula(halfFormula),

          // H: 100%
          formula(fullFormula)

        ]
      };
    });

    requests.push({
      updateCells: {
        start: {
          sheetId,
          rowIndex: last,
          columnIndex: 0
        },
        rows: data,
        fields: 'userEnteredValue'
      }
    });

    // ======================================
    // DATE FORMATTING
    // ======================================

    requests.push({
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: last,
          endRowIndex: last + selected.length,
          startColumnIndex: 2,
          endColumnIndex: 3
        },
        cell: {
          userEnteredFormat: {
            numberFormat: {
              type: 'DATE',
              pattern: 'dd/mm/yyyy'
            }
          }
        },
        fields: 'userEnteredFormat.numberFormat'
      }
    });

    // ======================================
    // SAVE TO GOOGLE SHEETS
    // ======================================

    stage = 'SAVE_TO_GOOGLE_SHEETS';

    console.log('[SHEETS] Saving rows:', selected.length);

    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: {
        requests
      }
    });

    console.log('[SHEETS] Saved successfully');

    // ======================================
    // SUCCESS RESPONSE
    // ======================================

    return res.status(200).json({
      success: true,
      saved: selected.length,
      rate,
      firstRow: last + 1,
      halfRate: rate / 2,
      fullRate: rate,
      total50: rate * selected.length / 2,
      total100: rate * selected.length
    });

  } catch (e) {

    // ======================================
    // DETAILED ERROR LOGGING
    // ======================================

    const apiError = e.response?.data?.error;

    const message =
      apiError?.message ||
      e.response?.data?.error_description ||
      (typeof apiError === 'string' ? apiError : null) ||
      e.message ||
      'Unknown error';

    // Do not log credentials or request headers
    const safeMessage = String(message)
      .replace(
        /-----BEGIN [^-]+-----[\s\S]*?-----END [^-]+-----/g,
        '[REDACTED KEY]'
      )
      .slice(0, 1000);

    console.error('[TDS INCENTIVE ERROR]', {
      stage,
      code: e.code || e.name,
      status: e.response?.status,
      message: safeMessage
    });

    return res.status(500).json({
      error:
        'เชื่อมต่อหรือบันทึกไม่สำเร็จ ' +
        'กรุณาตรวจสอบ Google Sheets ก่อนลองใหม่',
      stage
    });
  }
}

