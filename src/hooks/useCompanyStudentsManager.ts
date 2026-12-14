import { useState, useCallback, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import type { Company, CompanyStudent } from "./useCompaniesManager";
import {
  EnrollmentPersistenceError,
  insertEnrollmentsVerified,
} from "@/api/enrollments";

interface AvailableStudent {
  id: string;
  user_id: string;
  full_name: string;
  email: string;
  company_id: string | null;
  company_name: string | null;
}

interface CompanyCourse {
  id: string;
  title: string;
  organization_id: string;
  source_course_id: string | null;
  category_id: string | null;
  is_published: boolean;
}

const ENROLLMENT_BATCH_SIZE = 100;

export function useCompanyStudentsManager(organizationId: string) {
  // Students dialog
  const [showStudentsDialog, setShowStudentsDialog] = useState(false);
  const [selectedCompanyForStudents, setSelectedCompanyForStudents] = useState<Company | null>(null);
  const [companyStudents, setCompanyStudents] = useState<CompanyStudent[]>([]);
  const [isLoadingStudents, setIsLoadingStudents] = useState(false);
  const [studentSearchQuery, setStudentSearchQuery] = useState("");

  // Bulk assign students dialog
  const [showBulkAssignDialog, setShowBulkAssignDialog] = useState(false);
  const [selectedCompanyForAssign, setSelectedCompanyForAssign] = useState<Company | null>(null);
  const [availableStudents, setAvailableStudents] = useState<AvailableStudent[]>([]);
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [isLoadingAvailableStudents, setIsLoadingAvailableStudents] = useState(false);
  const [isAssigning, setIsAssigning] = useState(false);
  const [assignSearchQuery, setAssignSearchQuery] = useState("");
  const [showOnlyUnassigned, setShowOnlyUnassigned] = useState(false);

  // Bulk enroll to courses dialog
  const [showBulkEnrollDialog, setShowBulkEnrollDialog] = useState(false);
  const [selectedCompanyForEnroll, setSelectedCompanyForEnroll] = useState<Company | null>(null);
  const [courseRows, setCourseRows] = useState<CompanyCourse[]>([]);
  const availableCourses = courseRows.filter(c => c.organization_id === organizationId && c.is_published);
  const courseRequest = useRef(0);
  const [selectedCourseIds, setSelectedCourseIds] = useState<string[]>([]);
  const [isLoadingCourses, setIsLoadingCourses] = useState(false);
  const [isEnrolling, setIsEnrolling] = useState(false);

  const fetchCompanyStudents = useCallback(async (companyId: string) => {
    setIsLoadingStudents(true);
    try {
      const { data: profiles, error } = await supabase
        .from("profiles")
        .select("id, user_id, full_name, email, created_at")
        .eq("company_id", companyId)
        .order("full_name");

      if (error) throw error;

      // Get enrollments for each student
      const studentsWithEnrollments = await Promise.all(
        (profiles || []).map(async (profile) => {
          const { data: enrollments } = await supabase
            .from("enrollments")
            .select("progress, status, courses(title)")
            .eq("user_id", profile.user_id);

          return {
            ...profile,
            enrollments: (enrollments || []).map((e: Record<string, unknown>) => ({
              course_title: (e.courses as Record<string, string> | null)?.title || "Неизвестный курс",
              progress: (e.progress as number) || 0,
              status: (e.status as string) || "active",
            })),
          };
        })
      );

      setCompanyStudents(studentsWithEnrollments);
    } catch (error) {
      console.error("Error fetching company students:", error);
    } finally {
      setIsLoadingStudents(false);
    }
  }, []);

  const openStudentsDialog = async (company: Company) => {
    setSelectedCompanyForStudents(company);
    setShowStudentsDialog(true);
    setStudentSearchQuery("");
    await fetchCompanyStudents(company.id);
  };

  const fetchAvailableStudents = useCallback(async () => {
    setIsLoadingAvailableStudents(true);
    try {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, user_id, full_name, email, company_id, companies(name)")
        .eq("organization_id", organizationId)
        .order("full_name");

      if (error) throw error;

      setAvailableStudents(
        (data || []).map((p: Record<string, unknown>) => ({
          id: p.id as string,
          user_id: p.user_id as string,
          full_name: (p.full_name as string) || "Без имени",
          email: (p.email as string) || "",
          company_id: p.company_id as string | null,
          company_name: (p.companies as Record<string, string> | null)?.name || null,
        }))
      );
    } catch (error) {
      console.error("Error fetching available students:", error);
    } finally {
      setIsLoadingAvailableStudents(false);
    }
  }, [organizationId]);

  const openBulkAssignDialog = async (company: Company) => {
    setSelectedCompanyForAssign(company);
    setShowBulkAssignDialog(true);
    setSelectedStudentIds([]);
    setAssignSearchQuery("");
    await fetchAvailableStudents();
  };

  const assignStudentsToCompany = async () => {
    if (!selectedCompanyForAssign || selectedStudentIds.length === 0) {
      toast.error("Выберите учеников");
      return;
    }

    setIsAssigning(true);
    try {
      const { error } = await supabase
        .from("profiles")
        .update({ company_id: selectedCompanyForAssign.id })
        .in("id", selectedStudentIds);

      if (error) throw error;

      toast.success(`Привязано учеников: ${selectedStudentIds.length}`);
      setShowBulkAssignDialog(false);
      setSelectedStudentIds([]);
    } catch (error) {
      console.error("Error assigning students:", error);
      toast.error("Ошибка привязки учеников");
    } finally {
      setIsAssigning(false);
    }
  };

  useEffect(() => {
    setShowBulkEnrollDialog(false);
    setSelectedCompanyForEnroll(null);
    setSelectedCourseIds([]);
    setCourseRows([]);
    setIsLoadingCourses(false);
    return () => { courseRequest.current++; };
  }, [organizationId]);

  const fetchAvailableCourses = useCallback(async () => {
    const request = ++courseRequest.current;
    setCourseRows([]);
    setIsLoadingCourses(true);
    try {
      const { data, error } = await supabase
        .from("courses")
        .select("id, organization_id, title, source_course_id, category_id, is_published")
        .eq("organization_id", organizationId)
        .eq("is_published", true)
        .order("title");

      if (request !== courseRequest.current) return;
      if (error) throw error;
      setCourseRows(data ?? []);
    } catch {
      if (request === courseRequest.current) toast.error("Не удалось загрузить курсы. Откройте список ещё раз.");
    } finally {
      if (request === courseRequest.current) setIsLoadingCourses(false);
    }
  }, [organizationId]);

  const openBulkEnrollDialog = async (company: Company) => {
    setSelectedCompanyForEnroll(company);
    setShowBulkEnrollDialog(true);
    setSelectedCourseIds([]);
    await fetchAvailableCourses();
  };

  const enrollCompanyToCourses = async () => {
    if (isEnrolling || isLoadingCourses || !showBulkEnrollDialog) return;
    const selected = availableCourses.filter(course => selectedCourseIds.includes(course.id));
    if (!selectedCompanyForEnroll || !selected.length || selected.length !== selectedCourseIds.length) {
      toast.error("Выберите курсы");
      return;
    }

    setIsEnrolling(true);
    try {
      // Recheck before any insert. A draft or reclassified copy requires a fresh choice.
      const request = courseRequest.current;
      for (let i = 0; i < selected.length; i += ENROLLMENT_BATCH_SIZE) {
        const batch = selected.slice(i, i + ENROLLMENT_BATCH_SIZE);
        const { data, error } = await supabase.from("courses")
          .select("id, title, organization_id, source_course_id, is_published")
          .eq("organization_id", organizationId).eq("is_published", true)
          .in("id", batch.map(c => c.id));
        if (request !== courseRequest.current) return;
        if (error) throw error;
        if (!batch.every(c => data?.some(row => row.id === c.id && row.title === c.title &&
            row.organization_id === organizationId && row.is_published && row.source_course_id === c.source_course_id))) {
          setSelectedCourseIds([]);
          toast.error("Список курсов изменился. Выберите опубликованные курсы заново.");
          await fetchAvailableCourses();
          return;
        }
      }
      // Get all students from this company
      const { data: profiles, error: profilesError } = await supabase
        .from("profiles")
        .select("user_id")
        .eq("organization_id", organizationId)
        .eq("company_id", selectedCompanyForEnroll.id);

      if (request !== courseRequest.current) return;

      if (profilesError) throw profilesError;

      if (!profiles || profiles.length === 0) {
        toast.error("В организации нет учеников");
        return;
      }

      const userIds = Array.from(new Set(profiles.map((profile) => profile.user_id)));
      let enrolledCount = 0;
      let unavailable = 0;

      // Existing rows must remain untouched: upsert would reset status/progress.
      for (const courseId of selectedCourseIds) {
        const existingUserIds = new Set<string>();
        const availableUserIds = new Set<string>();
        for (let offset = 0; offset < userIds.length; offset += ENROLLMENT_BATCH_SIZE) {
          const userIdChunk = userIds.slice(offset, offset + ENROLLMENT_BATCH_SIZE);
          const { data: existing, error: existingError } = await supabase
            .from("enrollments")
            .select("user_id, status, expires_at")
            .eq("course_id", courseId)
            .in("user_id", userIdChunk);

          if (request !== courseRequest.current) return;
          if (existingError) throw existingError;
          for (const row of existing || []) {
            existingUserIds.add(row.user_id);
            if (row.status === "completed" || (row.status === "active" &&
                (!row.expires_at || Date.parse(row.expires_at) > Date.now()))) {
              availableUserIds.add(row.user_id);
            }
          }
        }

        // Do not reactivate a cancelled or expired assignment, or advertise access to it.
        unavailable += existingUserIds.size - availableUserIds.size;
        const missingUserIds = userIds.filter((userId) => !existingUserIds.has(userId));
        for (let offset = 0; offset < missingUserIds.length; offset += ENROLLMENT_BATCH_SIZE) {
          const missingRows = missingUserIds
            .slice(offset, offset + ENROLLMENT_BATCH_SIZE)
            .map((userId) => ({
              user_id: userId,
              course_id: courseId,
              status: "active",
              progress: 0,
            }));

          if (request !== courseRequest.current) return;
          await insertEnrollmentsVerified(missingRows);
          if (request !== courseRequest.current) return;
          enrolledCount += missingRows.length;
        }
      }

      if (enrolledCount > 0) {
        toast.success(`Добавлено зачислений: ${enrolledCount}`);
      } else if (unavailable === 0) {
        toast.info("Все ученики уже зачислены на выбранные курсы");
      }
      if (unavailable) {
        toast.info(`Требуют проверки доступа в карточках учеников: ${unavailable}. Прежние зачисления сохранены.`);
      }
      setShowBulkEnrollDialog(false);
      setSelectedCourseIds([]);
    } catch (error) {
      console.error("Error enrolling company:", error);
      if (error instanceof EnrollmentPersistenceError) {
        toast.error("База не подтвердила зачисление. Повторите операцию.");
      } else {
        toast.error("Ошибка зачисления");
      }
    } finally {
      setIsEnrolling(false);
    }
  };

  const filteredCompanyStudents = companyStudents.filter(
    (s) =>
      s.full_name?.toLowerCase().includes(studentSearchQuery.toLowerCase()) ||
      s.email?.toLowerCase().includes(studentSearchQuery.toLowerCase())
  );

  const filteredAvailableStudents = availableStudents.filter((s) => {
    const matchesSearch =
      s.full_name?.toLowerCase().includes(assignSearchQuery.toLowerCase()) ||
      s.email?.toLowerCase().includes(assignSearchQuery.toLowerCase());
    const matchesFilter = !showOnlyUnassigned || !s.company_id;
    return matchesSearch && matchesFilter;
  });

  return {
    // Students dialog
    showStudentsDialog,
    setShowStudentsDialog,
    selectedCompanyForStudents,
    companyStudents,
    filteredCompanyStudents,
    isLoadingStudents,
    studentSearchQuery,
    setStudentSearchQuery,
    openStudentsDialog,
    refreshCompanyStudents: fetchCompanyStudents,
    
    // Bulk assign dialog
    showBulkAssignDialog,
    setShowBulkAssignDialog,
    selectedCompanyForAssign,
    availableStudents,
    filteredAvailableStudents,
    selectedStudentIds,
    setSelectedStudentIds,
    isLoadingAvailableStudents,
    isAssigning,
    assignSearchQuery,
    setAssignSearchQuery,
    showOnlyUnassigned,
    setShowOnlyUnassigned,
    openBulkAssignDialog,
    assignStudentsToCompany,
    
    // Bulk enroll dialog
    showBulkEnrollDialog,
    setShowBulkEnrollDialog,
    selectedCompanyForEnroll,
    availableCourses,
    selectedCourseIds,
    setSelectedCourseIds,
    isLoadingCourses,
    isEnrolling,
    openBulkEnrollDialog,
    enrollCompanyToCourses,
    toggleStudentSelection: (studentId: string) => {
      setSelectedStudentIds((prev) =>
        prev.includes(studentId)
          ? prev.filter((id) => id !== studentId)
          : [...prev, studentId]
      );
    },
    toggleSelectAll: () => {
      const allIds = filteredAvailableStudents.map((s) => s.id);
      if (selectedStudentIds.length === allIds.length) {
        setSelectedStudentIds([]);
      } else {
        setSelectedStudentIds(allIds);
      }
    },
    toggleCourseSelection: (courseId: string) => {
      if (isEnrolling || isLoadingCourses || !availableCourses.some(c => c.id === courseId)) return;
      setSelectedCourseIds((prev) =>
        prev.includes(courseId)
          ? prev.filter((id) => id !== courseId)
          : [...prev, courseId]
      );
    },
  };
}

export type { CompanyStudent } from "./useCompaniesManager";
export type { AvailableStudent };
