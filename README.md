# TDS Incentive Manager

## ติดตั้ง
1. แตก ZIP แล้วอัปโหลดไฟล์และโฟลเดอร์ทั้งหมดภายใน (รวม api, public, package.json, vercel.json) ไปยัง root ของ GitHub repository `Rockmafia88/TDS_INCENTIVE` ไม่ต้องอัปโหลด ZIP เอง
2. Google Cloud Console: สร้าง project, เปิด Google Sheets API, สร้าง Service Account และ key JSON (ถ้านโยบายองค์กรอนุญาต) เก็บไฟล์ key ไว้เป็นความลับ
3. แชร์ Google Sheets ต้นฉบับให้ `client_email` ของ Service Account เป็น Editor เท่านั้น ไม่ต้องเปิดเป็น Public
4. Vercel: Import repository, Framework Preset = Other, Root Directory = root, Output Directory = public (กำหนดใน vercel.json แล้ว), Install Command ใช้ค่าเริ่มต้น
5. Environment Variables: GOOGLE_SERVICE_ACCOUNT_EMAIL = client_email, GOOGLE_PRIVATE_KEY = private_key (รวม BEGIN/END), APP_PASSWORD = รหัสผ่านสุ่มยาวอย่างน้อย 24 ตัวอักษร ไม่ใส่ค่าจริงใน GitHub
6. Deploy แล้วเปิด URL ของโปรเจกต์ ใส่ APP_PASSWORD ทดสอบอ่านข้อมูลก่อนบันทึกจริง

## ข้อมูล
- Spreadsheet ID ตั้งไว้แล้ว; `intensive_Onground` / `เงื่อนไข Insentive` A3:C38
- บันทึก A,C,D,E,F พร้อมสูตร G,H; ไม่กำหนด Paid หรือ Status; B ว่างตามแถวล่าสุด
- เพิ่มแถวใหม่หลังรายการจริงล่าสุดด้วย batchUpdate เพื่อไม่เขียนทับแถวแม่แบบหรือข้อมูลเดิม แต่การแทรกแถวอาจส่งผลกับสูตร/ช่วงอ้างอิงอื่น จึงควรทดสอบกับสำเนาก่อนใช้งานจริง
- ตรวจสอบชื่อ+วันที่+ชื่องาน+ประเภทซ้ำก่อนบันทึก; ยังไม่มี distributed lock จึงไม่รับประกันการป้องกันซ้ำเมื่อหลายผู้ใช้กดพร้อมกัน ใช้ผู้บันทึกคนเดียวก่อน
- รหัสผ่านร่วมส่งผ่าน HTTPS และเก็บในหน่วยความจำหน้าเว็บเท่านั้น ไม่ใช่ระบบบัญชีรายบุคคลหรือ rate limiting; จำกัดการเข้าถึง deployment เพิ่มเติมถ้าทำได้
- ข้อความเบิกเงินเป็นยอดตามรายการที่เลือก ไม่ใช่การยืนยันการโอนเงิน
- ยังไม่ได้ทดสอบกับบัญชี Google/Vercel จริง; ควรสำรอง Sheet และทดสอบบนสำเนา (แก้ spreadsheetId และ sheetId ใน api/incentive.js ให้ตรงสำเนา) ก่อนเปิดใช้งาน
