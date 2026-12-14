import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BulkEnrollDialog } from "../BulkEnrollDialog";

// Dialog interactions are isolated from the header query, covered separately.
vi.mock("../EnrollmentPractice", async importOriginal => ({
  ...await importOriginal<typeof import("../EnrollmentPractice")>(),
  useEnrollmentPractice: (_open: boolean, _org: string, rows: {id: string; practiceCodes?: string[]}[]) => ({
    codes: new Map(rows.map(c => [c.id, c.practiceCodes ?? []])),
  }),
}));

const original = {
  id: "3ef04715-2be1-4981-a5c1-c84e6b57087c",
  title: "Требования промышленной безопасности к подъёмным сооружениям",
  is_published: true, practiceCodes: ["Б.9.3", "Б.9.1"],
};
const copy = { id: "copy", title: original.title + " (копия)", source_course_id: original.id,
  is_published: true, practiceCodes: ["Б.9.3"] };
const copyLabel = "Б.9 · " + copy.title;
const props = {
  open: true, onOpenChange: vi.fn(), company: {
    id: "company", name: "Компания", created_at: "", inn: null, kpp: null, ogrn: null,
    address: null, director: null, email: null,
  },
  courses: [
    original, copy,
    { ...copy, id: "empty", title: copy.title + " (копия)", practiceCodes: [] },
    { ...copy, id: "draft", title: "Черновик", is_published: false },
    { id: "regular", title: "Первая помощь", is_published: true },
  ],
  selectedCourseIds: [] as string[], isLoading: false, isEnrolling: false,
  onToggleCourse: vi.fn(), onEnroll: vi.fn(),
};
function search(value: string) {
  fireEvent.change(screen.getByRole("textbox", { name: "Поиск курсов" }), { target: { value } });
}
const copyBox = () => screen.getByRole("checkbox", { name: copyLabel });

describe("Company course selection with practice", () => {
  it("distinguishes a programme from the areas actually available on each copy", () => {
    render(<BulkEnrollDialog {...props} selectedCourseIds={[copy.id]} />);
    expect(screen.queryByText("Черновик")).not.toBeInTheDocument();
    search("Б.9");
    expect(screen.getAllByRole("checkbox", { name: /^Б\.9 · / })).toHaveLength(3);
    for (const code of ["Б.9.3", "B 9 3"]) {
      search(code);
      expect(screen.getAllByRole("checkbox")).toHaveLength(2);
      expect(copyBox()).toBeChecked();
      expect(screen.getByRole("checkbox", { name: "Б.9 · " + original.title })).toBeInTheDocument();
    }
    search("Б.9.1");
    expect(screen.getByRole("checkbox")).toHaveAccessibleName("Б.9 · " + original.title);
    search("помощь");
    expect(screen.getByRole("checkbox")).toHaveAccessibleName("Первая помощь");
    search("");
    expect(copyBox()).toBeChecked();
  });

  it("toggles the copy ID exactly once by checkbox or by its title", () => {
    const onToggleCourse = vi.fn();
    render(<BulkEnrollDialog {...props} onToggleCourse={onToggleCourse} />);
    fireEvent.click(copyBox());
    expect(onToggleCourse).toHaveBeenCalledExactlyOnceWith(copy.id);
    onToggleCourse.mockClear();
    fireEvent.click(screen.getByText(copyLabel));
    expect(onToggleCourse).toHaveBeenCalledExactlyOnceWith(copy.id);
  });

  it("prevents pending or stale selection changes and submission while loading", () => {
    const busy = { ...props, selectedCourseIds: [copy.id], onToggleCourse: vi.fn() };
    const view = render(<BulkEnrollDialog {...busy} isEnrolling />);
    expect(copyBox()).toBeDisabled();
    fireEvent.click(screen.getByText(copyLabel));
    expect(busy.onToggleCourse).not.toHaveBeenCalled();
    view.rerender(<BulkEnrollDialog {...busy} isLoading />);
    expect(screen.queryByRole("checkbox", { name: copyLabel })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Зачислить/ })).toBeDisabled();
  });
});
