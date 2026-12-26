import { useState } from 'react';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadPublicCourseCatalog, type PublicCourseCatalog } from '@/lib/publicCourseCatalog';
import { usePublicCourseCatalog } from '@/hooks/usePublicCourseCatalog';
import { JourneyCount, JourneyDemo, useJourneyCatalog } from './JourneyDemo';

vi.mock('@/lib/publicCourseCatalog', () => ({ loadPublicCourseCatalog: vi.fn() }));
const load = vi.mocked(loadPublicCourseCatalog);

function snapshot(size: number, offset = 0): PublicCourseCatalog {
  const groups = Array.from({ length: size }, (_, i) => {
    const n = offset + i + 1;
    const course = {
      id: `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
      courseId: `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
      title: `Курс №${n}`,
      categoryName: `Направление №${n}`,
      description: '<p>Учебная программа</p>',
    };
    return { title: course.categoryName, count: 1, courses: [course] };
  });
  return { groups, examples: groups.slice(0, 3).map(group => group.courses[0]), totalCount: size, directionsCount: size };
}

function Landing({ play }: { play: (seconds: number) => void }) {
  const [chapter, setChapter] = useState(0);
  const catalog = useJourneyCatalog();
  return <>
    <b data-testid="hero"><JourneyCount catalog={catalog} /></b>
    <JourneyDemo catalog={catalog} chapter={chapter} onChapter={setChapter} onPlay={play} />
  </>;
}

function Store() {
  const { data } = usePublicCourseCatalog();
  return <p>{data?.totalCount}</p>;
}

function mount(legacy = false) {
  const client = new QueryClient({ defaultOptions: { queries: {
    retry: false, gcTime: Infinity, refetchOnWindowFocus: false,
  } } });
  const play = vi.fn();
  render(<QueryClientProvider client={client}>{legacy ? <Store /> : <Landing play={play} />}</QueryClientProvider>);
  return play;
}

afterEach(() => {
  cleanup();
  focusManager.setFocused(undefined);
  vi.useRealTimers();
  load.mockReset();
});

const example = () => screen.getByRole('link', { name: /Открыть в кабинете/ }) as HTMLAnchorElement;
const refocus = () => { focusManager.setFocused(false); focusManager.setFocused(true); };
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe('Journey catalogue', () => {
  it.each([
    [0, 'готовых курсов', 'направлений'],
    [1, 'готовый курс', 'направление'],
    [3, 'готовых курса', 'направления'],
    [5, 'готовых курсов', 'направлений'],
    [11, 'готовых курсов', 'направлений'],
    [14, 'готовых курсов', 'направлений'],
    [21, 'готовый курс', 'направление'],
    [24, 'готовых курса', 'направления'],
    [112, 'готовых курсов', 'направлений'],
  ] as const)('uses Russian forms for %i courses and directions', async (size, courses, directions) => {
    load.mockResolvedValue(snapshot(size));
    mount();
    const count = `${size} ${courses}`;
    expect(await screen.findByRole('heading', { name: count })).toBeVisible();
    expect(screen.getByTestId('hero').textContent).toBe(count);
    expect(screen.getByText(`Магазин курсов · ${size} ${directions}`)).toBeVisible();
    expect(load).toHaveBeenCalledTimes(1);
    if (!size) expect(screen.queryByRole('link', { name: /Открыть в кабинете/ })).toBeNull();
  });

  it('uses the selected current course ID rather than the marketplace card ID, with text-only descriptions', async () => {
    const data = snapshot(2);
    load.mockResolvedValue(data);
    mount();
    expect(await screen.findByText('Учебная программа')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Открыть магазин' })).toHaveAttribute('href', '/rostechnadzor-courses#catalog');
    fireEvent.click(screen.getByRole('button', { name: 'Показать курс «Курс №2»' }));
    const login = new URL(example().href);
    expect(login.pathname).toBe('/login');
    expect(login.searchParams.get('next')).toBe(`/organization?tab=services&catalogCourseId=${data.examples[1].courseId}`);
    expect(login.href).not.toContain(data.examples[1].id);
  });

  it('updates numbers and course links after five minutes and on return to a tab', async () => {
    vi.useFakeTimers();
    load.mockResolvedValueOnce(snapshot(2)).mockResolvedValueOnce(snapshot(1, 50)).mockResolvedValueOnce(snapshot(5, 80));
    mount();
    await tick(20);
    expect(screen.getByTestId('hero')).toHaveTextContent('2 готовых курса');
    fireEvent.click(screen.getByRole('button', { name: 'Показать курс «Курс №2»' }));
    await tick(5 * 60 * 1000);
    expect(screen.getByTestId('hero')).toHaveTextContent('1 готовый курс');
    expect(screen.getByRole('heading', { name: '1 готовый курс' })).toBeVisible();
    expect(screen.getByText('Магазин курсов · 1 направление')).toBeVisible();
    expect(screen.queryByText('Курс №2')).toBeNull();
    expect(example().href).toContain('000000000051');
    act(refocus);
    await tick(20);
    expect(screen.getByTestId('hero')).toHaveTextContent('5 готовых курсов');
    expect(screen.getByText('Магазин курсов · 5 направлений')).toBeVisible();
    expect(example().href).toContain('000000000081');
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('does not enable polling or override the focus setting on other catalogue pages', async () => {
    vi.useFakeTimers();
    load.mockResolvedValue(snapshot(2));
    mount(true);
    await tick(6 * 60 * 1000);
    act(refocus);
    await tick(20);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('shows no fake zero during loading or stale course after a failed refresh, and retries', async () => {
    load.mockResolvedValueOnce(snapshot(1)).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(snapshot(3, 10));
    mount();
    expect(screen.getByText('Загружаем каталог…')).toBeVisible();
    expect(screen.getByTestId('hero')).not.toHaveTextContent('0');
    expect(await screen.findByText('Курс №1')).toBeVisible();
    act(refocus);
    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось обновить каталог.');
    expect(screen.queryByText('Курс №1')).toBeNull();
    expect(screen.queryByText(/\d+ готов/)).toBeNull();
    expect(screen.queryByText(/\d+ направлен/)).toBeNull();
    expect(screen.queryByRole('link', { name: /Открыть в кабинете/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Повторить загрузку' }));
    expect(await screen.findByText('Курс №11')).toBeVisible();
    expect(screen.getByTestId('hero')).toHaveTextContent('3 готовых курса');
  });
});

describe('Journey chapters', () => {
  it('steps through the example in two clicks, remembers the step across tabs and allows a restart', async () => {
    load.mockResolvedValue(snapshot(1));
    mount();
    await screen.findByText('Курс №1');
    fireEvent.click(screen.getByRole('tab', { name: 'Курс с ИИ' }));
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Составить план' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    fireEvent.click(screen.getByRole('tab', { name: 'Доступ' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Курс с ИИ' }));
    fireEvent.click(screen.getByRole('button', { name: 'Добавить план в черновик' }));
    expect(screen.getByRole('status')).toHaveTextContent('План в черновике');
    fireEvent.click(screen.getByRole('button', { name: 'Повторить пример' }));
    expect(screen.getByText('Шаг 1 из 2')).toBeVisible();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('supports keyboard navigation, the five film offsets and three accessible screenshots', async () => {
    load.mockResolvedValue(snapshot(1));
    const play = mount();
    await screen.findByText('Курс №1');
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(5);
    fireEvent.keyDown(tabs[0], { key: 'ArrowLeft' });
    expect(tabs[4]).toHaveFocus();
    fireEvent.keyDown(tabs[4], { key: 'Home' });
    for (const [i, at] of [2.64, 7.64, 34.24, 38.64, 45.04].entries()) {
      expect(tabs[i]).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', tabs[i].id);
      if (i >= 2) {
        expect(screen.getByRole('img')).toHaveAttribute('src', '/journey/' + ['access.jpg', 'test.jpg', 'certificate.png'][i - 2]);
      }
      fireEvent.click(screen.getByRole('button', { name: /Смотреть с/ }));
      expect(play).toHaveBeenLastCalledWith(at);
      fireEvent.keyDown(tabs[i], { key: 'ArrowRight' });
    }
    expect(tabs[0]).toHaveFocus();
  });
});
