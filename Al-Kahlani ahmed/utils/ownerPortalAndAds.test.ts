import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createCleanInitialState } from '../data/seedData';
import type { OwnerBroadcastAd } from '../types/accounting';
import {
  deleteOwnerBroadcastRemote,
  fetchOwnerBroadcasts,
  fetchPlatformOverviewStats,
  filterActiveOwnerAds,
  upsertOwnerBroadcast,
} from './cloudSyncService';
import {
  hashOwnerPortalPassword,
  verifyOwnerPortalCredentials,
  verifyUnifiedOwnerCredentials,
} from './erpHelpers';
import { evaluateSubscriptionAccess, hashMasterKey } from './licenseEngine';

describe('Owner Direct Login, Cloud Ads Studio & Platform Telemetry', () => {
  it('supports direct developer login via email or phone on fresh state without plaintext secrets', () => {
    const fresh = createCleanInitialState();
    assert.equal(fresh.ownerConfig.ownerPortalEmail, 'mstfyahmed737@gmail.com');
    assert.equal(fresh.ownerConfig.ownerPhone, '737216610');
    assert.ok((fresh.ownerConfig.ownerPortalPasswordHash || '').length >= 64);
    assert.ok((fresh.ownerConfig.ownerPortalActivationKeyHash || '').length >= 64);
    assert.equal(Array.isArray(fresh.ownerBroadcasts), true);

    const testPass = 'dev-secret-sample-99';
    const testKey = 'KEY-SAMPLE-99';
    const testPassHash = hashOwnerPortalPassword(testPass);
    const testKeyHash = hashMasterKey(testKey);

    assert.equal(
      verifyUnifiedOwnerCredentials({
        identifier: fresh.ownerConfig.ownerPortalEmail,
        password: testPass,
        expectedEmail: fresh.ownerConfig.ownerPortalEmail,
        expectedPhone: fresh.ownerConfig.ownerPhone,
        expectedPasswordHash: testPassHash,
        expectedActivationKeyHash: testKeyHash,
      }).ok,
      true
    );

    assert.equal(
      verifyUnifiedOwnerCredentials({
        identifier: '967737216610',
        password: testPass,
        expectedEmail: fresh.ownerConfig.ownerPortalEmail,
        expectedPhone: fresh.ownerConfig.ownerPhone,
        expectedPasswordHash: testPassHash,
        expectedActivationKeyHash: testKeyHash,
      }).ok,
      true
    );

    assert.equal(
      verifyUnifiedOwnerCredentials({
        identifier: '737216610',
        password: 'wrong-password',
        expectedEmail: fresh.ownerConfig.ownerPortalEmail,
        expectedPhone: fresh.ownerConfig.ownerPhone,
        expectedPasswordHash: testPassHash,
        expectedActivationKeyHash: testKeyHash,
      }).ok,
      false
    );

    assert.equal(
      verifyOwnerPortalCredentials({
        username: '737216610',
        password: testPass,
        activationKey: testKey,
        expectedEmail: fresh.ownerConfig.ownerPortalEmail,
        expectedPhone: fresh.ownerConfig.ownerPhone,
        expectedPasswordHash: testPassHash,
        expectedActivationKeyHash: testKeyHash,
      }).ok,
      true
    );
  });

  it('filters out inactive and expired ads and sorts active ones newest first', () => {
    const ads: OwnerBroadcastAd[] = [
      {
        id: 'ad-expired',
        title: 'عرض قديم',
        body: 'منتهي',
        level: 'promo',
        expiresAt: '2026-12-01',
        isActive: true,
        createdAt: '2026-11-01T10:00:00Z',
        updatedAt: '2026-11-01T10:00:00Z',
      },
      {
        id: 'ad-paused',
        title: 'عرض متوقف',
        body: 'موقوف مؤقتاً',
        level: 'info',
        isActive: false,
        createdAt: '2026-12-10T10:00:00Z',
        updatedAt: '2026-12-12T10:00:00Z',
      },
      {
        id: 'ad-old-active',
        title: 'تعميم رقم 1',
        body: 'نشط أقدم',
        level: 'info',
        isActive: true,
        createdAt: '2026-12-05T08:00:00Z',
        updatedAt: '2026-12-05T08:00:00Z',
      },
      {
        id: 'ad-new-promo',
        title: 'خصم 25% للباقة السنوية',
        body: 'استخدم الكود الآن',
        level: 'promo',
        promoCode: 'KAHL25',
        discountPercent: 25,
        expiresAt: '2026-12-31',
        isActive: true,
        createdAt: '2026-12-14T10:00:00Z',
        updatedAt: '2026-12-15T09:00:00Z',
      },
    ];

    const active = filterActiveOwnerAds(ads, '2026-12-15');
    assert.equal(active.length, 2);
    assert.equal(active[0].id, 'ad-new-promo');
    assert.equal(active[1].id, 'ad-old-active');
  });

  it('fetches, upserts, and deletes owner_broadcasts via Supabase REST', async () => {
    const requests: Array<{ url: string; method: string; body?: string }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      requests.push({ url, method, body: typeof init?.body === 'string' ? init.body : undefined });

      if (method === 'GET' && url.includes('/rest/v1/owner_broadcasts')) {
        return new Response(
          JSON.stringify([
            {
              id: 'ad-1',
              title: 'عرض الافتتاح',
              body: 'خصم 20%',
              level: 'promo',
              promo_code: 'OPEN20',
              discount_percent: 20,
              cta_label: 'اشترك الآن',
              cta_url: 'https://example.com/offer',
              expires_at: '2027-01-01',
              is_active: true,
              created_at: '2026-12-15T00:00:00Z',
              updated_at: '2026-12-15T01:00:00Z',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(null, { status: 204 });
    };

    const fetched = await fetchOwnerBroadcasts({
      supabaseUrl: 'https://test.supabase.co',
      supabaseAnonKey: 'anon-key',
      includeInactive: false,
      fetchImpl: mockFetch,
    });
    assert.equal(fetched.ok, true);
    if (fetched.ok) {
      assert.equal(fetched.broadcasts.length, 1);
      assert.equal(fetched.broadcasts[0].promoCode, 'OPEN20');
      assert.equal(fetched.broadcasts[0].discountPercent, 20);
      assert.equal(fetched.broadcasts[0].ctaLabel, 'اشترك الآن');
    }
    assert.ok(requests[0].url.includes('is_active=eq.true'));

    const adToSave: OwnerBroadcastAd = {
      id: 'ad-2',
      title: 'تحديث جديد',
      body: 'إضافة المزامنة الفورية',
      level: 'info',
      promoCode: 'NEW26',
      discountPercent: 15,
      ctaLabel: 'تفاصيل',
      ctaUrl: 'https://example.com',
      expiresAt: '2027-02-01',
      isActive: true,
      createdAt: '2026-12-15T02:00:00Z',
      updatedAt: '2026-12-15T02:00:00Z',
    };
    const upserted = await upsertOwnerBroadcast({
      supabaseUrl: 'https://test.supabase.co',
      supabaseAnonKey: 'anon-key',
      accessToken: 'jwt-token',
      broadcast: adToSave,
      fetchImpl: mockFetch,
    });
    assert.equal(upserted.ok, true);
    assert.equal(requests[1].method, 'POST');
    assert.ok(requests[1].body?.includes('"promo_code":"NEW26"'));

    const deleted = await deleteOwnerBroadcastRemote({
      supabaseUrl: 'https://test.supabase.co',
      supabaseAnonKey: 'anon-key',
      accessToken: 'jwt-token',
      id: 'ad-2',
      fetchImpl: mockFetch,
    });
    assert.equal(deleted.ok, true);
    assert.equal(requests[2].method, 'DELETE');
    assert.ok(requests[2].url.includes('id=eq.ad-2'));
  });

  it('fetches platform overview stats via admin_overview_stats RPC', async () => {
    const noTokenRes = await fetchPlatformOverviewStats({
      supabaseUrl: 'https://test.supabase.co',
      supabaseAnonKey: 'anon-key',
      fetchImpl: (async () => new Response('{}', { status: 200 })) as typeof fetch,
    });
    assert.equal(noTokenRes.ok, false);

    const mockFetch: typeof fetch = async (input) => {
      assert.ok(String(input).endsWith('/rest/v1/rpc/admin_overview_stats'));
      return new Response(
        JSON.stringify({
          ok: true,
          total_subscriptions: 18,
          active_subscriptions: 14,
          trial_subscriptions: 3,
          total_branches: 42,
          total_users: 115,
          active_devices: 39,
          active_broadcasts: 2,
          total_revenue: 420000,
          generated_at: '2026-12-15T12:00:00Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const res = await fetchPlatformOverviewStats({
      supabaseUrl: 'https://test.supabase.co',
      supabaseAnonKey: 'anon-key',
      accessToken: 'jwt-token',
      fetchImpl: mockFetch,
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.stats.totalSubscriptions, 18);
      assert.equal(res.stats.activeSubscriptions, 14);
      assert.equal(res.stats.totalBranches, 42);
      assert.equal(res.stats.activeBroadcasts, 2);
      assert.equal(res.stats.totalRevenue, 420000);
    }
  });

  it('enforces maxBranches quota and suspended subscription status', () => {
    const activeAccess = evaluateSubscriptionAccess(
      {
        officeName: 'شركة النخبة',
        maxBranches: 5,
        endDate: '2027-01-01',
        status: 'active',
      },
      '2026-12-15'
    );
    assert.equal(activeAccess.ok, true);

    const suspendedAccess = evaluateSubscriptionAccess(
      {
        officeName: 'شركة موقوفة',
        maxBranches: 5,
        endDate: '2027-01-01',
        status: 'suspended',
      },
      '2026-12-15'
    );
    assert.equal(suspendedAccess.ok, false);
  });
});
