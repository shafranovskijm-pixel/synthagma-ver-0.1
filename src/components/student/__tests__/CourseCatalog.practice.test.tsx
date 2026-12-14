import React, { type ComponentProps } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CourseCatalog } from "../CourseCatalog";

vi.mock("@/utils/proxyFetch", () => ({ proxiedAssetUrl: (url: string) => url }));

type Props = ComponentProps<typeof CourseCatalog>;
const course = {
  id: "3ef04715-2be1-4981-a5c1-c84e6b57087c",
  title: "Требования промышленной безопасности к подъёмным сооружениям",
  description: null, duration: null, totalLessons: 10, completedLessons: 2,
  status: "in_progress" as const, progress: 20, skip_video_identification: true,
};
const copy = {
  ...course, id: "00000000-0000-4000-8000-000000000002",
  source_course_id: course.id, title: course.title + " (копия)",
};
const practice = { name: /Обучающий тренажёр/i };
function fixture(overrides: Partial<Props> = {}) {
  return {
    courses: [], categories: [], enrolledCourses: [course],
    onCourseClick: vi.fn(), onPractice: vi.fn(),
    practiceLinks: new Map([[course.id, [{code:"Б.9.3",kind:"official"}, {code:"Б.9.1",kind:"official"}] as const]]),
    ...overrides,
  };
}
afterEach(cleanup);

it("labels only the verified practice kind and never infers the source from a course title", () => {
  const view = render(<CourseCatalog {...fixture()} />);
  expect(screen.getByText("По перечням Ростехнадзора")).toBeVisible();
  const setLinks = (kind?: "authored" | "official") => view.rerender(<CourseCatalog {...fixture({
    practiceLinks: new Map([[course.id, [{code:"Б.9.3", kind}]]]),
  })}/>);
  setLinks("authored");
  expect(screen.getByText("Практикум СИНТАГМЫ")).toBeVisible();
  expect(screen.queryByText("По перечням Ростехнадзора")).toBeNull();
  setLinks();
  expect(screen.queryByText("Практикум СИНТАГМЫ")).toBeNull();
  expect(screen.queryByText("По перечням Ростехнадзора")).toBeNull();
  expect(screen.getByRole("button", practice)).toBeVisible();
});

it.each(["in_progress", "completed"] as const)("opens practice separately from a %s course", status => {
  const props = fixture({ enrolledCourses: [{ ...course, status }] });
  render(<CourseCatalog {...props} />);
  fireEvent.click(screen.getByRole("button", practice));
  expect(props.onPractice).toHaveBeenCalledTimes(1);
  expect(props.onPractice).toHaveBeenCalledWith(course.id);
  expect(props.onCourseClick).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: status === "completed" ? "Открыть результаты" : "Продолжить" }));
  expect(props.onCourseClick).toHaveBeenCalledWith(course.id, true);
  expect(props.onPractice).toHaveBeenCalledTimes(1);
});

it("finds Б.9 by Б.9.3 without transferring the practice link to an unconfirmed copy", () => {
  const other = { ...course, id: "00000000-0000-4000-8000-000000000003", title: "Другой курс" };
  const props = fixture({ enrolledCourses: [copy, course, other] });
  const view = render(<CourseCatalog {...props} />);
  expect(screen.getByText(other.title)).toBeVisible();
  expect(screen.getAllByRole("button", practice)).toHaveLength(1);
  fireEvent.change(screen.getByRole("textbox", { name: /Поиск курсов/ }), { target: { value: "Б.9.3" } });
  expect(screen.queryByText(other.title)).toBeNull();
  expect(screen.getByRole("heading", { name: "Б.9 · " + course.title })).toBeVisible();
  fireEvent.click(screen.getByRole("button", practice));
  expect(props.onPractice).toHaveBeenCalledWith(course.id);
  view.rerender(<CourseCatalog {...props} enrolledCourses={[copy]} />);
  expect(screen.queryByRole("button", practice)).toBeNull();
  view.rerender(<CourseCatalog {...props} enrolledCourses={[copy]} practiceLinks={new Map([[copy.id, [{code:"Б.9.3", kind:"official"}]]])} />);
  fireEvent.click(screen.getByRole("button", practice));
  expect(props.onPractice).toHaveBeenLastCalledWith(copy.id);
});

it("keeps practice separate from the photo status of an already enrolled course",()=>{
  const props = fixture({ enrolledCourses: [{ ...course, skip_video_identification: false }], isVideoIdentified: false });
  render(<CourseCatalog {...props} />);
  fireEvent.click(screen.getByRole("button",practice));
  expect(props.onPractice).toHaveBeenCalledWith(course.id);
  expect(props.onCourseClick).not.toHaveBeenCalled();
});

const unavailable: [string, Partial<Props>][] = [
  ["catalogue only", { courses: [{ ...course, is_enrolled: false, status: "not_enrolled" }], enrolledCourses: [] }],
  ["staff preview", { isAdminView: true }],
  ["locked course", { enrolledCourses: [{ ...course, status: "locked" }] }],

  ["no confirmed code", { practiceLinks: new Map([[course.id, []]]) }],
  ["missing lookup", { practiceLinks: undefined }],
  ["no handler", { onPractice: undefined }],
];
it.each(unavailable)("does not offer direct practice with %s", (_, overrides) => {
  render(<CourseCatalog {...fixture(overrides)} />);
  expect(screen.getByRole("heading", { name: "Б.9 · " + course.title })).toBeVisible();
  expect(screen.queryByRole("button", practice)).toBeNull();
});
