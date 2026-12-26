import type { ComponentProps } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StudentCourse } from "@/hooks/useStudentDashboard";
import { StudentToday } from "../StudentToday";

vi.mock("@/hooks/useThemeEnforcement", () => ({ useThemeEnforcement: () => true }));
vi.mock("@/utils/proxyFetch", () => ({ proxiedAssetUrl: (url: string) => url }));

const course: StudentCourse = {
  id: "c1", title: "Техническая графика", description: null, duration: null,
  totalLessons: 7, completedLessons: 2, progress: 29, status: "in_progress", skip_video_identification: true,
};

function props(overrides: Partial<ComponentProps<typeof StudentToday>> = {}) {
  return {
    courses: [course], onCourseClick: vi.fn(), canContinue: true, isVideoIdentified: false,
    workspaceKey: "test", orgName: "Тестовый центр", ...overrides,
  };
}

afterEach(cleanup);

describe("Ученик · Моё обучение", () => {
  it("uses assigned progress and the existing course handler, never inferring a lesson or deadline", () => {
    const data = props({ courses: [
      { ...course, id: "locked", status: "locked", title: "Скрытый курс" },
      { ...course, id: "done", status: "completed", title: "Архив" },
      { ...course, id: "new", title: "Новый курс", completedLessons: 0, progress: 0 },
      course,
    ] });
    render(<StudentToday {...data} />);
    expect(screen.getByRole("heading", { name: course.title })).toBeVisible();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "29");
    expect(screen.getByText("Пройдено уроков 2 из 7 · 29%")).toBeVisible();
    expect(screen.queryByText(/урок 3|срок|следующий урок/i)).toBeNull();
    expect(data.onCourseClick).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Продолжить" }));
    expect(data.onCourseClick).toHaveBeenCalledExactlyOnceWith(course.id, true);
  });

  it("keeps a current enrollment clickable while identity evidence is pending", () => {
    const docs = vi.fn();
    const data = props({ courses: [{ ...course, skip_video_identification: false }], onDocuments: docs });
    const view = render(<StudentToday {...data} />);
    expect(screen.getByRole("img", { name: /Идентификация/ })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Продолжить" }));
    expect(data.onCourseClick).toHaveBeenCalledExactlyOnceWith(course.id, true);
    expect(docs).not.toHaveBeenCalled();
    view.rerender(<StudentToday {...data} isVideoIdentified />);
    expect(screen.queryByRole("img", { name: /Идентификация/ })).toBeNull();
  });

  it("keeps the native learner path without a photo callback or a documents shortcut", () => {
    const data = props({ courses: [{ ...course, skip_video_identification: false }] });
    render(<StudentToday {...data} />);
    expect(screen.queryByText("Мои документы")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Продолжить" }));
    expect(data.onCourseClick).toHaveBeenCalledExactlyOnceWith(course.id, true);
  });

  it("exposes no additional entry point in a read-only view", () => {
    const data = props({ canContinue: false });
    render(<StudentToday {...data} />);
    expect(screen.getByRole("progressbar")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
    expect(data.onCourseClick).not.toHaveBeenCalled();
  });

  it("uses the supplied document action and time formatter without duplicating single-course statistics", () => {
    const documents = vi.fn();
    const format = vi.fn(() => "1ч 12м");
    render(<StudentToday {...props({ onDocuments: documents, totalProgress: 29, totalTimeSpent: 4320,
      totalCompletedLessons: 2, formatTime: format })} />);
    expect(format).toHaveBeenCalledWith(4320);
    expect(screen.getByText("1ч 12м")).toBeVisible();
    expect(screen.queryByText(/Средний прогресс/)).toBeNull();
    expect(screen.getAllByText(/Пройдено уроков/)).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Мои документы" }));
    expect(documents).toHaveBeenCalledTimes(1);
  });

  it.each([
    { courses: [] },
    { courses: [{ ...course, status: "locked" as const }] },
  ])("avoids a phantom recommendation without a usable assignment", ({ courses }) => {
    render(<StudentToday {...props({ courses })} />);
    expect(screen.getByRole("heading", { name: "Тестовый центр" })).toBeVisible();
    expect(screen.queryByText(course.title)).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it.each([
    { totalLessons: 0, completedLessons: 0, progress: 0 },
    { totalLessons: 1, completedLessons: 3, progress: Number.NaN },
  ])("does not invent lesson totals or a percentage for unconfirmed data", counters => {
    render(<StudentToday {...props({ courses: [{ ...course, ...counters }] })} />);
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.queryByText(/Пройдено уроков|NaN|0 из 0/)).toBeNull();
    expect(screen.getByRole("button", { name: "Открыть курс" })).toBeVisible();
  });

  it("distinguishes new courses from completed ones, keeping the catalogue route for both", () => {
    const data = props({ courses: [{ ...course, completedLessons: 0, progress: 0 }] });
    const view = render(<StudentToday {...data} />);
    fireEvent.click(screen.getByRole("button", { name: "Начать курс" }));
    expect(data.onCourseClick).toHaveBeenNthCalledWith(1, course.id, true);
    view.rerender(<StudentToday {...data} courses={[{ ...course, id: "done", status: "completed", progress: 100, completedLessons: 7 }]} />);
    fireEvent.click(screen.getByRole("button", { name: "Открыть курс" }));
    expect(data.onCourseClick).toHaveBeenNthCalledWith(2, "done", true);
  });
});
