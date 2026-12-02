import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HomeworkReviewDialog } from '../HomeworkReviewDialog';

interface ReviewResult {
  data: { id: string; status: string; reviewer_id: string | null } | null;
  error: { message: string; code?: string } | null;
}

const mocks = vi.hoisted(() => ({
  from: vi.fn(), update: vi.fn(), eq: vi.fn(), select: vi.fn(),
  maybeSingle: vi.fn<() => Promise<ReviewResult>>(),
  getUser: vi.fn(), invoke: vi.fn(), success: vi.fn(), error: vi.fn(),
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  from: mocks.from, auth: { getUser: mocks.getUser }, functions: { invoke: mocks.invoke },
} }));
vi.mock('sonner', () => ({ toast: { success: mocks.success, error: mocks.error } }));

const confirmedRow = { id: 'submission-a', status: 'approved', reviewer_id: 'reviewer-a' };
const submission = {
  id: 'submission-a', content: 'Synthetic answer', attachments: [], status: 'pending',
  score: null, reviewer_comment: null, submitted_at: '2026-09-09T00:00:00Z',
  student_name: 'Synthetic student', lesson_title: 'Synthetic homework',
};

beforeEach(() => {
  vi.clearAllMocks();
  const query = { update: mocks.update, eq: mocks.eq, select: mocks.select, maybeSingle: mocks.maybeSingle };
  mocks.from.mockReturnValue(query);
  mocks.update.mockReturnValue(query);
  mocks.eq.mockReturnValue(query);
  mocks.select.mockReturnValue(query);
  mocks.getUser.mockResolvedValue({ data: { user: { id: 'reviewer-a' } }, error: null });
  mocks.maybeSingle.mockResolvedValue({ data: confirmedRow, error: null });
  mocks.invoke.mockResolvedValue({ data: null, error: null });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });


const PB4_COURSE = '2c333f8c-4eb5-4a24-8e49-67b5ffd35072';
const PB4_PRACTICES = [
  'b70cf0b1-c6c3-40e9-a68f-e9ffea19c7b3',
  'fdf016ab-9286-4d58-94ec-989dd4e68e82',
  '6f1ac542-8b8c-42bc-9852-a5502104f1a3',
  'dff409ed-5e47-40c3-bef3-c76850edfafe',
];
const scopedSubmission = { ...submission, course_id: PB4_COURSE, lesson_id: PB4_PRACTICES[0] };
function openPracticeReview(overrides: Partial<typeof scopedSubmission> = {}) {
  const row = { ...scopedSubmission, ...overrides };
  const expectedStatus = row.status === 'pending' ? 'approved' : row.status;
  mocks.maybeSingle.mockResolvedValue({ data: { ...confirmedRow, status: expectedStatus }, error: null });
  const onUpdated = vi.fn();
  render(<HomeworkReviewDialog submission={row} open onOpenChange={vi.fn()} onUpdated={onUpdated} />);
  return { onUpdated, submit: () => fireEvent.click(screen.getByRole('button', { name: 'Отправить' })) };
}
function fillReview(score: string, comment: string) {
  fireEvent.change(screen.getByPlaceholderText('0-100'), { target: { value: score } });
  fireEvent.change(screen.getByPlaceholderText('Напишите комментарий к работе ученика...'), { target: { value: comment } });
}
function expectNoSaveStarted(onUpdated: ReturnType<typeof vi.fn>) {
  expect(mocks.getUser).not.toHaveBeenCalled();
  expect(mocks.from).not.toHaveBeenCalled();
  expect(mocks.update).not.toHaveBeenCalled();
  expect(mocks.invoke).not.toHaveBeenCalled();
  expect(mocks.success).not.toHaveBeenCalled();
  expect(onUpdated).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Отправить' })).toBeEnabled();
}

describe('HomeworkReviewDialog PB4 approved-practice evidence', () => {
  it.each(['', '-1', '101', '1.5'])('rejects invalid score %j before auth or database', score => {
    const view = openPracticeReview();
    fillReview(score, 'Observed practice result');
    view.submit();
    expect(mocks.error).toHaveBeenCalledExactlyOnceWith('Укажите целый балл от 0 до 100 для зачёта практики.');
    expectNoSaveStarted(view.onUpdated);
  });

  it.each(['', ' \t\n '])('rejects blank comment %j before auth or database', comment => {
    const view = openPracticeReview();
    fillReview('100', comment);
    view.submit();
    expect(mocks.error).toHaveBeenCalledExactlyOnceWith('Добавьте комментарий о фактически проверенной практике.');
    expectNoSaveStarted(view.onUpdated);
  });

  it.each(PB4_PRACTICES)('accepts an explicit zero and trimmed teacher evidence for scoped practice %s', async lesson_id => {
    const view = openPracticeReview({ lesson_id });
    expect(screen.getByText('Балл (обязательно, 0–100)')).toBeInTheDocument();
    expect(screen.getByText('Комментарий преподавателя (обязательно для зачёта практики)')).toBeInTheDocument();
    expect(screen.getByText(/Преподаватель подтверждает фактическое выполнение практики/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText('0-100')).toBeRequired();
    expect(screen.getByPlaceholderText('Напишите комментарий к работе ученика...')).toBeRequired();
    fillReview('0', '  Observed synthetic practice  ');
    view.submit();
    await waitFor(() => expect(view.onUpdated).toHaveBeenCalledOnce());
    expect(mocks.getUser).toHaveBeenCalledOnce();
    expect(mocks.update).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      status: 'approved', score: 0, reviewer_comment: 'Observed synthetic practice', reviewer_id: 'reviewer-a',
    }));
    expect(mocks.invoke).toHaveBeenCalledOnce();
    expect(mocks.error).not.toHaveBeenCalled();
  });

  it.each(['revision', 'rejected'])('keeps PB4 %s review optional', async status => {
    const view = openPracticeReview({ status });
    expect(screen.getByText('Балл (необязательно)')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('0-100')).not.toBeRequired();
    expect(screen.queryByText(/Преподаватель подтверждает фактическое выполнение практики/)).not.toBeInTheDocument();
    view.submit();
    await waitFor(() => expect(view.onUpdated).toHaveBeenCalledOnce());
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ status, score: null, reviewer_comment: null }));
    expect(mocks.error).not.toHaveBeenCalled();
  });

  it.each([
    { label: 'other course with the same lesson id', course_id: '00000000-0000-0000-0000-000000000099' },
    { label: 'PB4 non-practice lesson', lesson_id: 'a727e07e-0508-4428-b344-fe2f17b95cbe' },
    { label: 'missing course id', course_id: undefined },
    { label: 'missing lesson id', lesson_id: undefined },
  ])('keeps optional approval for $label', async ({ label: _label, ...overrides }) => {
    const view = openPracticeReview(overrides);
    expect(screen.getByText('Балл (необязательно)')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('0-100')).not.toBeRequired();
    view.submit();
    await waitFor(() => expect(view.onUpdated).toHaveBeenCalledOnce());
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'approved', score: null, reviewer_comment: null }));
    expect(mocks.error).not.toHaveBeenCalled();
  });

  it('saves exponent input 1e2 as the validated numeric100 rather than parseInt1', async () => {
    const view = openPracticeReview();
    fillReview('1e2', 'Observed full practice');
    expect(screen.getByPlaceholderText('0-100')).toHaveValue(100);
    view.submit();
    await waitFor(() => expect(view.onUpdated).toHaveBeenCalledOnce());
    expect(mocks.update).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ score: 100 }));
    expect(mocks.error).not.toHaveBeenCalled();
  });
});
