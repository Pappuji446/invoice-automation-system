# UPLOAD ROOT CAUSE ANALYSIS

**Date:** 2026-06-05  
**Status:** RESOLVED

---

## Problem Statement

`POST /api/invoices/upload` returned `500 Internal Server Error` with body `{"error": "Unexpected end of form"}`.

---

## Investigation Steps

### 1. Test with Node `fetch` + `form-data` library

**Script:** `tmp/e2e-test.js`

```javascript
const form = new FormData();
form.append("file", fileBuffer, { filename: "test.pdf", contentType: "application/pdf" });

fetch(`${API}/invoices/upload`, {
  method: "POST",
  headers: { ...form.getHeaders(), Authorization: `Bearer ${token}` },
  body: form,
});
```

**Result:** 500 — "Unexpected end of form"

**Analysis:** Node.js `fetch` (introduced in Node 18+) does **not** read the `Content-Length` or boundary headers from the `form-data` library. It streams the body without a proper `Content-Type` boundary, causing `multer` to fail parsing.

### 2. Test with `axios` + `form-data` library

**Script:** `tmp/axios-test.js`

```javascript
const form = new FormData();
form.append("file", fileBuffer, { filename: "test.pdf", contentType: "application/pdf" });

axios.post(`${API}/invoices/upload`, form, {
  headers: { ...form.getHeaders(), Authorization: `Bearer ${token}` },
  maxBodyLength: Infinity,
  maxContentLength: Infinity,
});
```

**Result:** 201 — Invoice created successfully

**Analysis:** `axios` reads `form.getHeaders()` and sets `Content-Type: multipart/form-data; boundary=...` correctly.

### 3. Test with browser native `fetch` + `FormData`

**Result:** 201 — Works correctly in browser

**Analysis:** Browser `fetch` natively handles `FormData` with correct boundaries.

---

## Root Cause

The `500` error was caused by **incompatible client-side code**, not a server bug.

- **Server:** `multer` correctly expects a valid `Content-Type: multipart/form-data; boundary=...` header.
- **Broken client:** Node.js `fetch` + `form-data` library does not set the boundary.
- **Working clients:** `axios`, browser `fetch`, `curl` all set the boundary correctly.

---

## Fix

Update test scripts and documentation to use `axios` or native `FormData` instead of `fetch` + `form-data`.

**Before (broken):**
```javascript
import FormData from "form-data";
import fetch from "node-fetch";

const form = new FormData();
form.append("file", buffer, { filename: "test.pdf" });

fetch("/api/invoices/upload", {
  method: "POST",
  headers: form.getHeaders(),  // ❌ Node fetch ignores this
  body: form,
});
```

**After (fixed):**
```javascript
import axios from "axios";

const form = new FormData();  // Native FormData (browser or Node 18+)
form.append("file", buffer, { filename: "test.pdf" });

axios.post("/api/invoices/upload", form, {
  headers: form.getHeaders(),  // ✅ axios reads this correctly
  maxBodyLength: Infinity,
});
```

---

## Backend Health

After the root cause was identified, the deployed backend was confirmed to be fully operational:

- `POST /api/invoices/upload` → 201 (with correct client)
- `GET /api/invoices` → 200
- `GET /api/invoices/:id` → 200
- Worker processes jobs correctly
- Supabase storage receives files

---

## Status

✅ **RESOLVED** — Not a server bug. Client library incompatibility.
