import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export type CourseChoice = { id: string; title: string };
export type LessonContext = { course: CourseChoice; lesson: CourseChoice; organizationId: string };

interface Enrollment {
  status: string | null;
  expires_at: string | null;
  courses: (CourseChoice & { organization_id: string; is_published: boolean | null }) | null;
}

export function currentCourseOptions(enrollments: Enrollment[], orgId: string, now = Date.now()) {
  const courses = new Map<string, CourseChoice>();
  for (const enrollment of enrollments) {
    const course = enrollment.courses;
    if (!course?.is_published || course.organization_id !== orgId) continue;
    const active = enrollment.status === "active" &&
      (!enrollment.expires_at || Date.parse(enrollment.expires_at) > now);
    if (!active && enrollment.status !== "completed") continue;
    courses.set(course.id, { id: course.id, title: course.title });
  }
  return [...courses.values()].sort((a, b) => a.title.localeCompare(b.title, "ru"));
}

interface Recipient {
  id: string;
  name: string;
  courses: CourseChoice[];
}

/** Resolve a recipient only for an opened chat. The server rechecks enrolment on send. */
export function useStudentRecipient(userId?: string) {
  const [state, setState] = useState<{ userId: string; value?: Recipient; error?: string }>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!userId) { setState(undefined); return; }
    let cancelled = false;
    setState(undefined);
    (async () => {
      const [profile, enrollment] = await Promise.all([
        supabase.from("profiles").select("organization_id, organizations(name)").eq("user_id", userId)
          .is("archived_at", null).is("blocked_at", null).maybeSingle(),
        supabase.from("enrollments").select("status, expires_at, courses(id, title, organization_id, is_published)")
          .eq("user_id", userId).in("status", ["active", "completed"]),
      ]);
      if (cancelled) return;
      if (profile.error || enrollment.error) throw new Error();
      const id = profile.data?.organization_id;
      if (!id) {
        setState({ userId, error: "Не удалось определить ваш учебный центр." });
        return;
      }
      setState({ userId, value: {
        id, name: profile.data?.organizations?.name || "Учебный центр",
        courses: currentCourseOptions(enrollment.data ?? [], id),
      } });
    })().catch(() => {
      if (!cancelled) setState({ userId, error: "Не удалось загрузить список курсов." });
    });
    return () => { cancelled = true; };
  }, [userId, retry]);
  const current = state?.userId === userId ? state : undefined;
  return { recipient: current?.value, error: current?.error, retry: () => setRetry(n => n + 1) };
}

export function CourseSelector({ courses, onChange, value, required, disabled }: {
  courses: CourseChoice[]; onChange: (id: string) => void; value: string; required: boolean; disabled?: boolean;
}) {
  return (
    <label className="block min-w-0 text-xs font-medium">
      Курс
      <select className="mt-1 block h-10 w-full min-w-0 truncate rounded-lg border border-input bg-background px-2 text-sm font-normal"
        aria-label="Курс" disabled={disabled} required={required} value={value}
        onChange={event => onChange(event.target.value)}>
        <option value="" disabled={required}>{required ? "Выберите курс" : "Общий вопрос"}</option>
        {courses.map(course => <option key={course.id} value={course.id}>{course.title}</option>)}
      </select>
    </label>
  );
}
