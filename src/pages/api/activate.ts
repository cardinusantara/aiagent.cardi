import type { APIRoute } from 'astro';
import { createClient } from '@supabase/supabase-js';
import bcrypt from 'bcryptjs';

export const prerender = false;

function getSupabaseAdmin() {
  const supabaseUrl =
    import.meta.env.PUBLIC_SUPABASE_URL ||
    import.meta.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.PUBLIC_SUPABASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    '';

  const supabaseServiceKey =
    import.meta.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    import.meta.env.PUBLIC_SUPABASE_ANON_KEY ||
    process.env.PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    '';

  if (!supabaseUrl || !supabaseServiceKey) {
    return null;
  }

  return createClient(supabaseUrl, supabaseServiceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

function jsonResponse(payload: Record<string, unknown>, status: number) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export const POST: APIRoute = async ({ request }) => {
  try {
    const supabaseAdmin = getSupabaseAdmin();
    if (!supabaseAdmin) {
      return jsonResponse(
        { error: 'Konfigurasi Supabase server (URL atau Service Role Key) belum lengkap.' },
        500
      );
    }

    const body = await request.json();
    const rawCardId = body.cardId ?? body.card_id;
    const rawBusinessName = body.businessName ?? body.business_name;
    const rawPlaceId = body.placeId ?? body.place_id;
    const rawReviewUrl = body.reviewUrl ?? body.review_url;
    const rawPin = body.pin;

    const cardId = typeof rawCardId === 'string' ? rawCardId.trim() : '';
    const businessName = typeof rawBusinessName === 'string' ? rawBusinessName.trim() : '';
    const placeId = typeof rawPlaceId === 'string' ? rawPlaceId.trim() : '';
    const reviewUrl = typeof rawReviewUrl === 'string' ? rawReviewUrl.trim() : '';

    if (!cardId || !businessName || !placeId || !reviewUrl || !rawPin) {
      return jsonResponse(
        { error: 'Data tidak lengkap. card_id, business_name, place_id, review_url, dan pin wajib diisi.' },
        400
      );
    }

    const sanitizedPin = String(rawPin).trim();
    if (!/^\d{4}$/.test(sanitizedPin)) {
      return jsonResponse({ error: 'PIN harus berupa 4 digit angka.' }, 400);
    }

    const { data: existingCard, error: fetchError } = await supabaseAdmin
      .from('cards')
      .select('card_id, is_active')
      .eq('card_id', cardId)
      .maybeSingle();

    if (fetchError) {
      return jsonResponse(
        { error: `Terjadi kesalahan sistem saat memeriksa data kartu: ${fetchError.message}` },
        500
      );
    }

    if (!existingCard) {
      return jsonResponse({ error: 'Kode kartu tidak terdaftar.' }, 404);
    }

    const hashedPin = await bcrypt.hash(sanitizedPin, 10);
    const standardizedReviewUrl = placeId
      ? `https://search.google.com/local/writereview?placeid=${placeId}`
      : reviewUrl;

    const { error: updateError } = await supabaseAdmin
      .from('cards')
      .update({
        business_name: businessName,
        place_id: placeId,
        review_url: standardizedReviewUrl,
        pin_hash: hashedPin,
        is_active: true,
        updated_at: new Date().toISOString(),
      })
      .eq('card_id', cardId);

    if (updateError) {
      return jsonResponse(
        { error: `Gagal memperbarui status kartu: ${updateError.message}` },
        500
      );
    }

    return jsonResponse(
      {
        success: true,
        message: 'Kartu berhasil diaktifkan.',
        data: {
          cardId,
          businessName,
          reviewUrl: standardizedReviewUrl,
        },
      },
      200
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Terjadi kesalahan internal pada server.';
    return jsonResponse({ error: message }, 500);
  }
};
