import Omise from 'omise';
import { OmiseChargeResponse } from '@/types';

function getOmiseClient() {
  return Omise({
    publicKey: process.env.OMISE_PUBLIC_KEY,
    secretKey: process.env.OMISE_SECRET_KEY,
  });
}

export interface PaidCharge {
  chargeId: string;
  amountThb: number;
}

interface PromptPayChargeResult {
  chargeId: string;
  qrCodeUrl: string;
  amount: number;
}

export async function createPromptPayCharge(
  amountThb: number,
  goalId: string,
  userId: string,
  description: string
): Promise<PromptPayChargeResult> {
  try {
    const amountSatangs = amountThb * 100;

    // Create source
    const source = await getOmiseClient().sources.create({
      type: 'promptpay',
      amount: amountSatangs,
      currency: 'thb',
    });

    // Create charge
    const charge = await getOmiseClient().charges.create({
      amount: amountSatangs,
      currency: 'thb',
      source: source.id,
      description,
      metadata: {
        goal_id: goalId,
        user_id: userId,
      },
    });

    const qrCodeUrl = charge.source?.scannable_code?.image?.download_uri || '';

    if (!qrCodeUrl) {
      throw new Error(`PromptPay charge created (${charge.id}) but QR code URL is missing`);
    }

    return {
      chargeId: charge.id,
      qrCodeUrl,
      amount: amountThb,
    };
  } catch (error) {
    console.error('Error creating PromptPay charge:', error);
    throw error;
  }
}

/**
 * A webhook body is only a hint: anyone can post one, and Omise's own advice is
 * to look the charge up. This asks Omise, using our secret key, what happened.
 */
export async function getPaidCharge(chargeId: string): Promise<PaidCharge | null> {
  const charge = await getOmiseClient().charges.retrieve(chargeId);
  return toPaidCharge(charge as unknown as OmiseChargeResponse);
}

export function toPaidCharge(charge: OmiseChargeResponse): PaidCharge | null {
  const paid = charge.status === 'successful' && charge.paid === true && charge.currency.toLowerCase() === 'thb';
  return paid ? { chargeId: charge.id, amountThb: charge.amount / 100 } : null;
}
