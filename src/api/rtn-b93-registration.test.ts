import { beforeEach, describe, expect, it, vi } from 'vitest';
import { registerRtnB93Source } from './rtn-editorial';

const api = vi.hoisted(() => ({ invoke: vi.fn(), rpc: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: api.rpc, functions: { invoke: api.invoke } } }));
const receipt = { source_id: '11111111-1111-4111-8111-111111111111', bank_ids: [{ id: '22222222-2222-4222-8222-222222222222', code: 'B.9.3' }] };
beforeEach(() => { vi.resetAllMocks(); api.invoke.mockResolvedValue({ data: receipt, error: null }); });

describe('B9.3 registration API', () => {
  it('sends only the constant operation through the existing authenticated transport and projects its receipt', async () => {
    api.invoke.mockResolvedValue({ data: { ...receipt, private_debug: 'must not escape' }, error: null });
    expect(await registerRtnB93Source()).toEqual(receipt);
    expect(api.invoke).toHaveBeenCalledExactlyOnceWith('rtn-source-check', { body: { operation: 'register-b93' } });
    expect(api.rpc).not.toHaveBeenCalled();
  });
  it.each([
    {}, { ...receipt, source_id: 'not-a-uuid' }, { ...receipt, bank_ids: [] },
    { ...receipt, bank_ids: [{ ...receipt.bank_ids[0], code: 'A.1' }] },
    { ...receipt, bank_ids: [{ ...receipt.bank_ids[0], code: 'B.1.1' }] },
    { ...receipt, bank_ids: [{ ...receipt.bank_ids[0], code: 'B.9.2' }] },
    { ...receipt, bank_ids: [{ ...receipt.bank_ids[0], id: null }] },
    { ...receipt, bank_ids: [receipt.bank_ids[0], receipt.bank_ids[0]] },
  ])('rejects an incomplete/cross-bank receipt (%j)', async data => {
    api.invoke.mockResolvedValue({ data, error: null });
    await expect(registerRtnB93Source()).rejects.toThrow('Не удалось подтвердить подключение Б.9.3'); expect(api.invoke).toHaveBeenCalledTimes(1);
  });
  it('does not automatically retry transport failures', async () => {
    api.invoke.mockResolvedValue({ data: null, error: new Error('offline') });
    await expect(registerRtnB93Source()).rejects.toThrow('Сервер не выполнил обработку источника'); expect(api.invoke).toHaveBeenCalledTimes(1);
  });
  it('does not accept a worker error as a registration receipt', async () => {
    api.invoke.mockResolvedValue({ data: { ...receipt, error: 'registration-denied' }, error: null });
    await expect(registerRtnB93Source()).rejects.toThrow('Сервер не выполнил обработку источника');
    expect(api.invoke).toHaveBeenCalledTimes(1);
  });
});
