import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  safeInvoke: vi.fn(),
  maybeSingle: vi.fn(),
  profileMaybeSingle: vi.fn(),
  remainingResult: {
    data: [] as Array<{
      id: string;
      user_id: string;
      course_id: string;
      status: string | null;
      expires_at: string | null;
    }>,
    error: null as unknown,
  },
  ensureEnrollmentVerified: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
  toastWarning: vi.fn(),
}));

vi.mock("@/utils/safeInvoke", () => ({ safeInvoke: mocks.safeInvoke }));
vi.mock("@/utils/credentials", () => ({
  generateStrongPassword: () => "StrongPass123",
  isValidEmail: () => true,
}));
vi.mock("sonner", () => ({
  toast: {
    error: mocks.toastError,
    success: mocks.toastSuccess,
    warning: mocks.toastWarning,
  },
}));
vi.mock("@/api/enrollments", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/enrollments")>();
  return {
    ...actual,
    ensureEnrollmentVerified: mocks.ensureEnrollmentVerified,
  };
});
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({ maybeSingle: mocks.profileMaybeSingle }),
            }),
          }),
        };
      }
      if (table !== "enrollments") throw new Error(`Unexpected table: ${table}`);
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({ maybeSingle: mocks.maybeSingle }),
            in: () => Promise.resolve(mocks.remainingResult),
          }),
        }),
      };
    },
  },
}));

import { useStudentManagement } from "@/hooks/useStudentManagement";

const activeCourse = (courseId: string) => ({
  id: `enrollment-${courseId}`,
  user_id: "student-1",
  course_id: courseId,
  status: "active",
  expires_at: null,
});

describe("useStudentManagement enrollment release compatibility", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.safeInvoke.mockResolvedValue({
      data: {
        success: true,
        user_id: "student-1",
        is_existing: true,
        message: "Ученик зачислен на курс",
      },
      error: null,
    });
    mocks.maybeSingle.mockResolvedValue({
      data: activeCourse("course-1"),
      error: null,
    });
    mocks.profileMaybeSingle.mockResolvedValue({
      data: {
        user_id: "student-1",
        organization_id: "org-1",
        student_group_id: "group-1",
      },
      error: null,
    });
    mocks.remainingResult = { data: [], error: null };
    mocks.ensureEnrollmentVerified.mockResolvedValue(activeCourse("course-2"));
  });

  it.each(["checking", "verification_error", "quota"] as const)("preserves %s student-limit feedback without submitting a student", async reason => {
    const refetchLimits = vi.fn();
    const onRefresh = vi.fn();
    const { result } = renderHook(() => useStudentManagement({
      organizationId: "org-1", onRefresh, refetchLimits,
      checkStudentLimit: () => ({ allowed: false, reason, message: "Проверяем право добавления" }),
    }));
    let created = true;
    await act(async () => { created = await result.current.createStudent({ name: "Synthetic learner" }); });
    expect(created).toBe(false);
    expect(mocks.safeInvoke).not.toHaveBeenCalled();
    expect(onRefresh).not.toHaveBeenCalled();
    expect(refetchLimits).not.toHaveBeenCalled();
    const options = mocks.toastError.mock.calls[0][1];
    if (reason === "checking") expect(options).not.toHaveProperty("action");
    if (reason === "quota") expect(options.action.label).toBe("Перейти на тариф");
    if (reason === "verification_error") {
      expect(options.action.label).toBe("Повторить проверку");
      await act(async () => { options.action.onClick(); });
      expect(refetchLimits).toHaveBeenCalledExactlyOnceWith();
      expect(mocks.safeInvoke).not.toHaveBeenCalled();
    }
  });

  it("accepts an older Edge response only after a fresh active enrollment read-back", async () => {
    const onRefresh = vi.fn();
    const { result } = renderHook(() => useStudentManagement({
      organizationId: "org-1",
      onRefresh,
    }));

    let created = false;
    await act(async () => {
      created = await result.current.createStudent({
        name: "Билык А. Ю.",
        courseIds: ["course-1"],
      });
    });

    expect(created).toBe(true);
    expect(mocks.maybeSingle).toHaveBeenCalledTimes(1);
    expect(mocks.safeInvoke).toHaveBeenCalledWith(
      "register-student",
      expect.objectContaining({
        body: expect.objectContaining({
          enrollment_request_source: "organization_add_student",
        }),
      }),
    );
    expect(mocks.toastSuccess).toHaveBeenCalledWith("Ученик зачислен на курс");
    expect(mocks.toastError).not.toHaveBeenCalled();
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("passes validated details and requires the updated server to confirm them", async () => {
    mocks.safeInvoke.mockResolvedValueOnce({ data: { success: true, user_id: "student-1", is_existing: true, details_confirmed: true }, error: null });
    const { result } = renderHook(() => useStudentManagement({ organizationId: "org-1", onRefresh: vi.fn() }));
    let created = false;
    await act(async () => { created = await result.current.createStudent({ name: "Иванов", department: " Участок 2 ", snils: "00100199832", birth_date: "15.06.1990", confirm_identity: true }); });
    expect(created).toBe(true);
    expect(mocks.safeInvoke).toHaveBeenCalledWith("register-student", expect.objectContaining({ body: expect.objectContaining({ department: "Участок 2", snils: "001-001-998 32", birth_date: "1990-06-15", confirm_identity: true }) }));
  });

  it("does not claim new fields saved against an older Edge deployment", async () => {
    const onRefresh = vi.fn();
    const { result } = renderHook(() => useStudentManagement({ organizationId: "org-1", onRefresh }));
    let created = true;
    await act(async () => { created = await result.current.createStudent({ name: "Иванов", department: "Участок 2" }); });
    expect(created).toBe(false);
    expect(mocks.toastWarning).toHaveBeenCalledWith(expect.stringContaining("сервер не подтвердил"));
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
    expect(onRefresh).toHaveBeenCalled();
  });
  it("does not treat the v4 details flag as confirmation of a current job position", async () => {
    mocks.safeInvoke.mockResolvedValueOnce({ data: { success: true, user_id: "student-1", is_existing: true, details_confirmed: true }, error: null });
    const { result } = renderHook(() => useStudentManagement({ organizationId: "org-1", onRefresh: vi.fn() }));
    let created = true;
    await act(async () => { created = await result.current.createStudent({ name: "Иванов", job_position: "Водитель", courseIds: ["course-1"] }); });
    expect(created).toBe(false);
    expect(mocks.toastWarning).toHaveBeenCalledWith(expect.stringContaining("сервер не подтвердил должность"));
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
    expect(mocks.maybeSingle).not.toHaveBeenCalled();
  });
  it("submits a current job position and requires its own server confirmation", async () => {
    mocks.safeInvoke.mockResolvedValueOnce({ data: { success: true, user_id: "student-1", is_existing: true, details_confirmed: true, job_position_confirmed: true }, error: null });
    const { result } = renderHook(() => useStudentManagement({ organizationId: "org-1", onRefresh: vi.fn() }));
    let created = false;
    await act(async () => { created = await result.current.createStudent({ name: "Иванов", job_position: " Водитель " }); });
    expect(created).toBe(true);
    expect(mocks.safeInvoke).toHaveBeenCalledWith("register-student", expect.objectContaining({ body: expect.objectContaining({ job_position: "Водитель" }) }));
  });

  it("retains new credentials when staff detail persistence returns partial success", async () => {
    mocks.safeInvoke.mockResolvedValueOnce({ data: { success: false, partial_success: true, student_created: true, user_id: "student-1", login: "test_login", password: "test_password", error: "Сведения не подтверждены" }, error: null });
    const { result } = renderHook(() => useStudentManagement({ organizationId: "org-1", onRefresh: vi.fn() }));
    await act(async () => { await result.current.createStudent({ name: "Иванов", confirm_identity: true, courseIds: ["course-1"] }); });
    expect(mocks.toastWarning).toHaveBeenCalledWith(expect.stringContaining("test_login"));
    expect(mocks.toastWarning).toHaveBeenCalledWith(expect.stringContaining("test_password"));
    expect(mocks.maybeSingle).not.toHaveBeenCalled();
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
  });

  it("passes the selected group and proves membership before reporting success", async () => {
    const onRefresh = vi.fn();
    const { result } = renderHook(() => useStudentManagement({
      organizationId: "org-1",
      onRefresh,
    }));

    let created = false;
    await act(async () => {
      created = await result.current.createStudent({
        name: "Иванов Иван Иванович",
        groupId: "group-1",
      });
    });

    expect(created).toBe(true);
    expect(mocks.safeInvoke).toHaveBeenCalledWith(
      "register-student",
      expect.objectContaining({
        body: expect.objectContaining({ student_group_id: "group-1" }),
      }),
    );
    expect(mocks.profileMaybeSingle).toHaveBeenCalledTimes(1);
    expect(mocks.toastSuccess).toHaveBeenCalledWith(
      expect.stringContaining("Группа назначена"),
    );
    expect(mocks.toastWarning).not.toHaveBeenCalled();
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("does not report success when the selected group was not persisted", async () => {
    mocks.profileMaybeSingle.mockResolvedValueOnce({
      data: {
        user_id: "student-1",
        organization_id: "org-1",
        student_group_id: null,
      },
      error: null,
    });
    const onRefresh = vi.fn();
    const { result } = renderHook(() => useStudentManagement({
      organizationId: "org-1",
      onRefresh,
    }));

    let created = true;
    await act(async () => {
      created = await result.current.createStudent({
        name: "Иванов Иван Иванович",
        groupId: "group-1",
      });
    });

    expect(created).toBe(false);
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
    expect(mocks.toastWarning).toHaveBeenCalledWith(
      expect.stringContaining("база не подтвердила добавление в выбранную группу"),
      { duration: 30000 },
    );
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("rejects success when the database does not prove enrollment", async () => {
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
    const onRefresh = vi.fn();
    const { result } = renderHook(() => useStudentManagement({
      organizationId: "org-1",
      onRefresh,
    }));

    let created = true;
    await act(async () => {
      created = await result.current.createStudent({
        name: "Билык А. Ю.",
        courseIds: ["course-1"],
      });
    });

    expect(created).toBe(false);
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
    expect(mocks.toastWarning).toHaveBeenCalledWith(
      expect.stringContaining(
        "база не подтвердила зачисление на все выбранные курсы",
      ),
      { duration: 30000 },
    );
    expect(mocks.toastError).not.toHaveBeenCalled();
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("rejects a first-course success when learner access has expired", async () => {
    mocks.maybeSingle.mockResolvedValue({
      data: {
        ...activeCourse("course-1"),
        expires_at: "2020-01-01T00:00:00.000Z",
      },
      error: null,
    });
    const onRefresh = vi.fn();
    const { result } = renderHook(() => useStudentManagement({
      organizationId: "org-1",
      onRefresh,
    }));

    let created = true;
    await act(async () => {
      created = await result.current.createStudent({
        name: "Билык А. Ю.",
        courseIds: ["course-1"],
      });
    });

    expect(created).toBe(false);
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
    expect(mocks.toastWarning).toHaveBeenCalledWith(
      expect.stringContaining(
        "Срок доступа ученика к курсу истёк. Измените срок доступа в карточке ученика.",
      ),
      { duration: 30000 },
    );
    expect(mocks.toastError).not.toHaveBeenCalled();
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("does not report multi-course success when a remaining course expired", async () => {
    mocks.remainingResult = {
      data: [{
        ...activeCourse("course-2"),
        expires_at: "2020-01-01T00:00:00.000Z",
      }],
      error: null,
    };
    const onRefresh = vi.fn();
    const { result } = renderHook(() => useStudentManagement({
      organizationId: "org-1",
      onRefresh,
    }));

    let created = true;
    await act(async () => {
      created = await result.current.createStudent({
        name: "Билык А. Ю.",
        courseIds: ["course-1", "course-2"],
      });
    });

    expect(created).toBe(false);
    expect(mocks.ensureEnrollmentVerified).not.toHaveBeenCalled();
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
    expect(mocks.toastWarning).toHaveBeenCalledWith(
      expect.stringContaining(
        "Срок доступа ученика к курсу истёк. Измените срок доступа в карточке ученика.",
      ),
      { duration: 30000 },
    );
    expect(mocks.toastError).not.toHaveBeenCalled();
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("keeps an active remaining enrollment without inserting a duplicate", async () => {
    mocks.remainingResult = { data: [activeCourse("course-2")], error: null };
    const { result } = renderHook(() => useStudentManagement({
      organizationId: "org-1",
      onRefresh: vi.fn(),
    }));

    let created = false;
    await act(async () => {
      created = await result.current.createStudent({
        name: "Билык А. Ю.",
        courseIds: ["course-1", "course-2"],
      });
    });

    expect(created).toBe(true);
    expect(mocks.ensureEnrollmentVerified).not.toHaveBeenCalled();
    expect(mocks.toastSuccess).toHaveBeenCalledTimes(1);
  });

  it("inserts and verifies a missing remaining enrollment", async () => {
    mocks.remainingResult = { data: [], error: null };
    const { result } = renderHook(() => useStudentManagement({
      organizationId: "org-1",
      onRefresh: vi.fn(),
    }));

    let created = false;
    await act(async () => {
      created = await result.current.createStudent({
        name: "Билык А. Ю.",
        courseIds: ["course-1", "course-2"],
      });
    });

    expect(created).toBe(true);
    expect(mocks.ensureEnrollmentVerified).toHaveBeenCalledWith({
      user_id: "student-1",
      course_id: "course-2",
      status: "active",
      progress: 0,
    });
  });

  it("closes the form and preserves generated credentials after partial multi-course creation", async () => {
    mocks.safeInvoke.mockResolvedValueOnce({
      data: {
        success: true,
        user_id: "student-1",
        is_existing: false,
        login: "student_12345",
        password: "StrongPass123",
      },
      error: null,
    });
    mocks.ensureEnrollmentVerified
      .mockResolvedValueOnce(activeCourse("course-2"))
      .mockRejectedValueOnce(new Error("course-3 unavailable"));

    const onRefresh = vi.fn();
    const { result } = renderHook(() => useStudentManagement({
      organizationId: "org-1",
      onRefresh,
    }));

    act(() => {
      result.current.setShowAddStudentDialog(true);
    });

    let created = true;
    await act(async () => {
      created = await result.current.createStudent({
        name: "Новый Ученик",
        courseIds: ["course-1", "course-2", "course-3"],
      });
    });

    expect(created).toBe(false);
    expect(mocks.ensureEnrollmentVerified).toHaveBeenNthCalledWith(1, {
      user_id: "student-1",
      course_id: "course-2",
      status: "active",
      progress: 0,
    });
    expect(mocks.ensureEnrollmentVerified).toHaveBeenNthCalledWith(2, {
      user_id: "student-1",
      course_id: "course-3",
      status: "active",
      progress: 0,
    });
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(result.current.showAddStudentDialog).toBe(false);
    expect(mocks.toastWarning).toHaveBeenCalledWith(
      expect.stringContaining(
        "Логин: student_12345, пароль: StrongPass123",
      ),
      { duration: 30000 },
    );
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
    expect(mocks.toastError).not.toHaveBeenCalled();
    expect(mocks.safeInvoke).toHaveBeenCalledWith(
      "register-student",
      expect.objectContaining({
        body: expect.objectContaining({
          email: null,
          custom_login: null,
          custom_password: null,
        }),
      }),
    );
  });

  const enrollmentOnlyPartial = {
    success: false, partial_success: true, student_created: true, profile_persisted: true,
    enrollment_confirmed: false, code: "ENROLLMENT_NOT_CONFIRMED", error: "Зачисление не подтверждено",
    is_existing: false, user_id: "student-1",
  };

  it.each([enrollmentOnlyPartial, { success: true, is_existing: false, user_id: "student-1" }])(
    "assigns the missing selected course to the confirmed new profile once", async data => {
      mocks.safeInvoke.mockResolvedValueOnce({ data, error: null });
      mocks.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
      mocks.ensureEnrollmentVerified.mockResolvedValueOnce(activeCourse("course-1"));
      const { result } = renderHook(() => useStudentManagement({ organizationId: "org-1", onRefresh: vi.fn() }));
      let created = false;
      await act(async () => { created = await result.current.createStudent({ name: "QA", courseIds: ["course-1"] }); });
      expect(created).toBe(true);
      expect(mocks.ensureEnrollmentVerified).toHaveBeenCalledExactlyOnceWith({
        user_id: "student-1", course_id: "course-1", status: "active", progress: 0,
      });
      expect(mocks.safeInvoke).toHaveBeenCalledTimes(1);
    },
  );

  it("does not create a second enrollment when the server write already committed", async () => {
    mocks.safeInvoke.mockResolvedValueOnce({ data: enrollmentOnlyPartial, error: null });
    const { result } = renderHook(() => useStudentManagement({ organizationId: "org-1", onRefresh: vi.fn() }));
    let created = false;
    await act(async () => { created = await result.current.createStudent({ name: "QA", courseIds: ["course-1"] }); });
    expect(created).toBe(true);
    expect(mocks.ensureEnrollmentVerified).not.toHaveBeenCalled();
  });

  it.each([{ quota_code: "QUOTA" }, { recovery_required: true }, { profile_persisted: false }])(
    "preserves server restrictions on partial registration", async flags => {
      mocks.safeInvoke.mockResolvedValueOnce({ data: { ...enrollmentOnlyPartial, ...flags }, error: null });
      const { result } = renderHook(() => useStudentManagement({ organizationId: "org-1", onRefresh: vi.fn() }));
      let created = true;
      await act(async () => { created = await result.current.createStudent({ name: "QA", courseIds: ["course-1"] }); });
      expect(created).toBe(false);
      expect(mocks.maybeSingle).not.toHaveBeenCalled();
      expect(mocks.ensureEnrollmentVerified).not.toHaveBeenCalled();
    },
  );

  it("requires the exact new profile in the selected organization before completing assignment", async () => {
    mocks.safeInvoke.mockResolvedValueOnce({ data: enrollmentOnlyPartial, error: null });
    mocks.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    mocks.profileMaybeSingle.mockResolvedValueOnce({ data: null, error: null });
    const { result } = renderHook(() => useStudentManagement({ organizationId: "org-1", onRefresh: vi.fn() }));
    let created = true;
    await act(async () => { created = await result.current.createStudent({ name: "QA", courseIds: ["course-1"] }); });
    expect(created).toBe(false);
    expect(mocks.ensureEnrollmentVerified).not.toHaveBeenCalled();
  });

  it("surfaces a persisted-profile partial success without a success toast, mail, or client read-back", async () => {
    const partialMessage = "Ученик сохранён, но зачисление на курс не подтверждено.";
    mocks.safeInvoke.mockResolvedValueOnce({
      data: {
        success: false,
        partial_success: true,
        profile_persisted: true,
        enrollment_confirmed: false,
        user_id: "student-1",
        is_existing: false,
        login: "student_12345",
        password: "StrongPass123",
        code: "STUDENT_CREATED_ENROLLMENT_FAILED",
        message: partialMessage,
      },
      error: null,
    });
    mocks.maybeSingle.mockRejectedValue(new Error("partial success must not trigger a read-back"));
    const onRefresh = vi.fn();
    const { result } = renderHook(() => useStudentManagement({
      organizationId: "org-1",
      onRefresh,
    }));

    let created = true;
    await act(async () => {
      created = await result.current.createStudent({
        name: "Билык А. Ю.",
        email: "bilyk@example.test",
        courseIds: ["course-1"],
      });
    });

    expect(created).toBe(false);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(mocks.toastWarning).toHaveBeenCalledWith(expect.stringContaining(partialMessage));
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
    expect(mocks.toastError).not.toHaveBeenCalled();
    expect(mocks.maybeSingle).not.toHaveBeenCalled();
    expect(mocks.safeInvoke).toHaveBeenCalledTimes(1);
    expect(mocks.safeInvoke).toHaveBeenCalledWith("register-student", expect.any(Object));
  });
});
