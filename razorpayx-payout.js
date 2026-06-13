// Vercel Serverless Function: api/razorpayx-payout.js
// Deploy this to your secore-api Vercel project

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const {
    keyId, keySecret, mode, amount, currency = 'INR',
    fundAccountDetails, narration, referenceId
  } = req.body;

  if (!keyId || !keySecret) return res.status(400).json({ error: 'Missing RazorpayX credentials' });
  if (!amount || amount <= 0) return res.status(400).json({ error: 'Invalid amount' });

  const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  const headers = {
    'Authorization': `Basic ${auth}`,
    'Content-Type': 'application/json'
  };

  try {
    // Step 1: Create or fetch contact
    const contactRes = await fetch('https://api.razorpay.com/v1/contacts', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: fundAccountDetails.name,
        email: fundAccountDetails.email || undefined,
        contact: fundAccountDetails.phone || undefined,
        type: 'vendor',
        reference_id: 'QCHK_' + fundAccountDetails.name.replace(/\s/g, '_')
      })
    });
    const contact = await contactRes.json();
    if (!contact.id) throw new Error('Contact creation failed: ' + JSON.stringify(contact));

    // Step 2: Create fund account (UPI or bank)
    let fundAccountBody;
    if (mode === 'UPI' && fundAccountDetails.upiId) {
      fundAccountBody = {
        contact_id: contact.id,
        account_type: 'vpa',
        vpa: { address: fundAccountDetails.upiId }
      };
    } else if (fundAccountDetails.bankAccount && fundAccountDetails.ifsc) {
      fundAccountBody = {
        contact_id: contact.id,
        account_type: 'bank_account',
        bank_account: {
          name: fundAccountDetails.name,
          ifsc: fundAccountDetails.ifsc,
          account_number: fundAccountDetails.bankAccount
        }
      };
    } else {
      throw new Error('No valid payment details (UPI ID or Bank Account)');
    }

    const faRes = await fetch('https://api.razorpay.com/v1/fund_accounts', {
      method: 'POST', headers, body: JSON.stringify(fundAccountBody)
    });
    const fa = await faRes.json();
    if (!fa.id) throw new Error('Fund account creation failed: ' + JSON.stringify(fa));

    // Step 3: Create payout
    const payoutRes = await fetch('https://api.razorpay.com/v1/payouts', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        account_number: process.env.RAZORPAYX_ACCOUNT_NUMBER, // Set in Vercel env
        fund_account_id: fa.id,
        amount: Math.round(amount * 100), // paise
        currency,
        mode: mode === 'UPI' ? 'UPI' : 'IMPS',
        purpose: 'payout',
        queue_if_low_balance: true,
        reference_id: referenceId,
        narration: narration || 'QCheckPro Payout'
      })
    });
    const payout = await payoutRes.json();

    if (payout.id) {
      return res.status(200).json({
        success: true,
        payout_id: payout.id,
        utr: payout.utr || payout.id,
        status: payout.status,
        referenceId
      });
    } else {
      throw new Error(payout.error?.description || JSON.stringify(payout));
    }

  } catch (e) {
    console.error('RazorpayX error:', e.message);
    return res.status(500).json({ success: false, message: e.message });
  }
}
