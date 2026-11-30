import {google} from 'googleapis';
import {timingSafeEqual,createHash} from 'node:crypto';
const spreadsheetId='1Clm7lgMNR14gL5PcYSOWwj55ykoEvw0GzzGZADSZDiM';
const sheetId=1884525907, tab='intensive_Onground';
const names=['ร็อค','ปั้น','แบงค์','โด่ง','เชษ','วิก','หยก','ไผ่','มาร์ค','X','เปค'];
const types=['กทม','ต่างจังหวัด','วันเดินทาง','วัน Standby'];
const hash=s=>createHash('sha256').update(s).digest();
const normalize=s=>String(s??'').trim().normalize('NFC');
const str=s=>({userEnteredValue:{stringValue:s}}), num=n=>({userEnteredValue:{numberValue:n}}), formula=s=>({userEnteredValue:{formulaValue:s}});
function serial(d){if(!/^\d{4}-\d{2}-\d{2}$/.test(d))return NaN;const t=Date.parse(d+'T00:00:00Z');if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==d)return NaN;return t/86400000+25569;}
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(!['GET','POST'].includes(req.method))return res.status(405).json({error:'Method not allowed'});
 const pw=process.env.APP_PASSWORD;
 if(!pw||!process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL||!process.env.GOOGLE_PRIVATE_KEY)return res.status(503).json({error:'ยังไม่ได้ตั้งค่า Environment Variables'});
 const supplied=req.headers['x-app-password'];
 if(typeof supplied!=='string'||!timingSafeEqual(hash(supplied),hash(pw)))return res.status(401).json({error:'รหัสผ่านไม่ถูกต้อง'});
 try{
 const auth=new google.auth.JWT({email:process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,key:process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g,'\n'),scopes:['https://www.googleapis.com/auth/spreadsheets']});
 const sheets=google.sheets({version:'v4',auth});
 const r=await sheets.spreadsheets.values.get({spreadsheetId,range:"'เงื่อนไข Insentive'!A3:C38",valueRenderOption:'UNFORMATTED_VALUE'});
 const rates=(r.data.values||[]).filter(x=>types.includes(x[0])&&typeof x[1]==='number'&&typeof x[2]==='number'&&x[2]>=0);
 if(req.method==='GET')return res.json({names,types,rates});
 const b=typeof req.body==='string'?JSON.parse(req.body):req.body||{};
 const job=normalize(b.job),type=b.type,date=serial(b.date),count=b.count;
 const selected=Array.isArray(b.names)?[...new Set(b.names)]:[];
 if(!job||job.length>200||!types.includes(type)||!Number.isInteger(count)||count<0||count>100000||!Number.isFinite(date)||!selected.length||!selected.every(n=>names.includes(n)))return res.status(400).json({error:'ข้อมูลไม่ถูกต้อง'});
 const match=rates.filter(x=>x[0]===type&&x[1]<=count).at(-1);if(!match)return res.status(422).json({error:'ไม่พบอัตรา Incentive'});
 const current=await sheets.spreadsheets.values.get({spreadsheetId,range:`'${tab}'!A3:N`,valueRenderOption:'UNFORMATTED_VALUE',dateTimeRenderOption:'SERIAL_NUMBER'});
 const rows=current.data.values||[];
 const duplicates=selected.filter(n=>rows.some(x=>normalize(x[0])===n&&Number(x[2])===date&&normalize(x[3])===job&&normalize(x[4])===type));
 if(duplicates.length)return res.status(409).json({error:'พบรายการซ้ำ: '+duplicates.join(', ')+' (ยังไม่ได้บันทึก)'});
 // Insert fresh rows after last actual work/payment record; never overwrite template or existing rows.
 let last=2;rows.forEach((x,i)=>{if([0,1,2,3,8,9,10,11,12,13].some(j=>x[j]!==undefined&&x[j]!==''&&x[j]!==null))last=i+3;});
 const metadata=await sheets.spreadsheets.get({spreadsheetId,fields:'sheets(properties(sheetId,gridProperties(rowCount)) )'});
 const grid=metadata.data.sheets.find(s=>s.properties.sheetId===sheetId)?.properties.gridProperties.rowCount;
 if(!grid||last>grid)throw new Error('Grid mismatch');
 const requests=[];
 if(last===grid)requests.push({appendDimension:{sheetId,dimension:'ROWS',length:selected.length}});
 else {if(last+selected.length>grid)requests.push({appendDimension:{sheetId,dimension:'ROWS',length:last+selected.length-grid}});requests.push({insertDimension:{range:{sheetId,dimension:'ROWS',startIndex:last,endIndex:last+selected.length},inheritFromBefore:true}});}
 const data=selected.map((name,i)=>{const row=last+i+1;return {values:[str(name),{}, {...num(date),userEnteredFormat:{numberFormat:{type:'DATE',pattern:'dd/mm/yyyy'}}},str(job),str(type),num(count),formula(`=IF(H${row}="","",H${row}/2)`),formula(`=IFERROR(INDEX('เงื่อนไข Insentive'!$C$3:$C$38,MAX(FILTER(ROW('เงื่อนไข Insentive'!$B$3:$B$38)-ROW('เงื่อนไข Insentive'!$B$3)+1,('เงื่อนไข Insentive'!$A$3:$A$38=E${row})*('เงื่อนไข Insentive'!$B$3:$B$38<=F${row})))),"")`)]};});
 requests.push({updateCells:{start:{sheetId,rowIndex:last,columnIndex:0},rows:data,fields:'userEnteredValue'}});
 requests.push({repeatCell:{range:{sheetId,startRowIndex:last,endRowIndex:last+selected.length,startColumnIndex:2,endColumnIndex:3},cell:{userEnteredFormat:{numberFormat:{type:'DATE',pattern:'dd/mm/yyyy'}}},fields:'userEnteredFormat.numberFormat'}});
 await sheets.spreadsheets.batchUpdate({spreadsheetId,requestBody:{requests}});
 return res.json({saved:selected.length,rate:match[2],firstRow:last+1});
 }catch(e){console.error('Sheets request failed',e.code||e.name);return res.status(500).json({error:'เชื่อมต่อหรือบันทึกไม่สำเร็จ กรุณาตรวจสอบ Google Sheets ก่อนลองใหม่'});}
}
