import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it } from "vitest";
import { PublicCourseExplorer } from "../PublicCourseExplorer";

afterEach(cleanup);

const lifting = {
  id: "listing", courseId: "6959da6e-a8c7-5243-bf85-0f66e62fd413",
  title: "Б.9 · Требования промышленной безопасности к подъемным сооружениям",
  description: null, categoryName: "Промышленность",
};
function open() {
  render(<MemoryRouter><PublicCourseExplorer catalog={{
    groups: [{ title: lifting.categoryName, count: 1, courses: [lifting] },
      { title: "Другие", count: 0, courses: [] }],
    examples: [], totalCount: 1, directionsCount: 2,
  }} /></MemoryRouter>);
  return screen.getByRole("searchbox");
}

it("keeps the exact search empty until the visitor explicitly chooses a broader programme", () => {
  const search = open();
  fireEvent.change(search, {target: {value: "B 9 3"}});
  expect(screen.getByRole("status")).toHaveTextContent("Найдено: 0");
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.getByText(/входит ли в них тренажёр Б.9.3/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", {name:"Показать программы Б.9"}));
  expect(search).toHaveValue("Б.9");
  expect(screen.getByRole("link")).toHaveAccessibleName("Открыть в кабинете: " + lifting.title);
});

it("ignores unknown areas, terms and programmes outside the selected direction", () => {
  const search = open();
  for (const value of ["Б.9.4", "Б.9.3 другое", "Б.1.1"]) {
    fireEvent.change(search, {target: {value}});
    expect(screen.queryByText(/Показать программы/)).toBeNull();
  }
  fireEvent.change(screen.getByRole("combobox"), {target: {value:"Другие"}});
  fireEvent.change(search, {target: {value:"Б.9.3"}});
  expect(screen.queryByText(/Показать программы/)).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
});
