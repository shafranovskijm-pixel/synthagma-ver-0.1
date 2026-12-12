import { matchesClassifiedCourse, parseCourseCodeSearch } from "@/lib/courseClassification";
import { useState, useEffect, useCallback, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Course, CourseCategory, CourseFilter, CourseViewMode } from "@/types";
import {
  fetchCourses,
  fetchCategories,
  createCourse,
  courseCreationErrorMessage,
  updateCourse,
  deleteCourse,
  publishCourse,
  duplicateCourse,
  PracticeCopyError,
  createCategory,
  updateCategory,
  deleteCategory
} from "@/api/courses";
import { fetchOrganizationCourseOverview } from "@/api/organizationSummary";
import { qk } from "@/lib/queryKeys";
import { toast } from "sonner";

interface UseCoursesReturn {
  courses: Course[];
  error: string | null;
  categories: CourseCategory[];
  isLoading: boolean;
  // Filtering
  filter: CourseFilter;
  setFilter: (filter: CourseFilter) => void;
  categoryFilter: string;
  setCategoryFilter: (categoryId: string) => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  viewMode: CourseViewMode;
  setViewMode: (mode: CourseViewMode) => void;
  filteredCourses: Course[];
  // Course CRUD
  create: (title: string, description?: string, categoryId?: string) => Promise<Course | null>;
  update: (courseId: string, updates: Partial<Course>) => Promise<boolean>;
  remove: (courseId: string) => Promise<boolean>;
  publish: (courseId: string, isPublished: boolean) => Promise<boolean>;
  duplicate: (courseId: string) => Promise<Course | null>;
  // Category CRUD
  createCat: (name: string, color: string) => Promise<CourseCategory | null>;
  updateCat: (categoryId: string, updates: Partial<CourseCategory>) => Promise<boolean>;
  removeCat: (categoryId: string) => Promise<boolean>;
  refresh: () => void;
  updateCourseLocally: (courseId: string, updates: Partial<Course>) => void;
  reorderCourses: (activeId: string, overId: string) => Promise<void>;
}

interface UseCoursesOptions {
  initialCourses?: Course[];
  initialCategories?: CourseCategory[];
  /** True when the parent loader has finished (even if result is []). Prevents treating [] as "ready". */
  parentReady?: boolean;
}

export function useCourses(organizationId: string | null, options?: UseCoursesOptions): UseCoursesReturn {
  // Only consider preloaded when parent explicitly says data is ready AND there are courses
  const hasPreloadedData = !!(options?.initialCourses && options.initialCourses.length > 0);
  const parentReady = options?.parentReady ?? false;
  const [courses, setCourses] = useState<Course[]>(options?.initialCourses || []);
  const [categories, setCategories] = useState<CourseCategory[]>(options?.initialCategories || []);
  const [isLoading, setIsLoading] = useState(!hasPreloadedData && !parentReady);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const queryClient = useQueryClient();
  
  // Filters
  const [filter, setFilter] = useState<CourseFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState<CourseViewMode>("grid");

  // Sync preloaded data from parent when it changes
  useEffect(() => {
    if (options?.initialCourses && options.initialCourses.length > 0) {
      setCourses(options.initialCourses);
      setIsLoading(false);
      setError(null);
    } else if (parentReady) {
      // Parent finished loading but returned empty — that's genuinely empty
      setCourses(options?.initialCourses || []);
      setIsLoading(false);
      setError(null);
    }
  }, [options?.initialCourses, parentReady]);

  useEffect(() => {
    if (options?.initialCategories) {
      setCategories(options.initialCategories);
    }
  }, [options?.initialCategories]);

  // Only fetch from DB if no preloaded data provided
  useEffect(() => {
    if (hasPreloadedData && refreshKey === 0) return; // Skip initial fetch — but allow manual refresh

    let cancelled = false;

    const load = async () => {
      if (!organizationId) {
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      setError(null);
      try {
        const [coursesData, categoriesData] = await Promise.all([
          fetchCourses(organizationId),
          fetchCategories(organizationId)
        ]);

        if (cancelled) return;

        // Preserve known counts across the base list refresh so a later
        // overview failure doesn't reset counters to zero.
        setCourses((prev) => {
          const previousCounts = new Map(
            prev.map((course) => [
              course.id,
              { studentsCount: course.studentsCount, lessonsCount: course.lessonsCount },
            ])
          );
          return coursesData.map((course) => {
            const known = previousCounts.get(course.id);
            return known
              ? { ...course, studentsCount: known.studentsCount, lessonsCount: known.lessonsCount }
              : course;
          });
        });
        setCategories(categoriesData);

        // Phase 4B.1.b — pull per-course counts from the aggregate RPC
        // (get_organization_course_overview) via React Query cache so
        // useOrganizationSummary and useCourses share one in-flight
        // request. Errors keep already-known counts.
        if (organizationId) {
          queryClient
            .fetchQuery({
              queryKey: qk.org.courseOverview(organizationId),
              queryFn: () => fetchOrganizationCourseOverview(organizationId),
              staleTime: 30_000,
            })
            .then((rows) => {
              if (cancelled) return;
              const map = new Map(rows.map((r) => [r.courseId, r]));
              setCourses((prev) =>
                prev.map((c) => {
                  const row = map.get(c.id);
                  if (row) {
                    return { ...c, studentsCount: row.studentsCount, lessonsCount: row.lessonsCount };
                  }
                  return c;
                })
              );
            })
            .catch((e) => {
              if (cancelled) return;
              console.warn("[useCourses] course overview failed, keeping known counts:", e);
            });
        }
      } catch (err: any) {
        if (cancelled) return;
        console.error("Error loading courses:", err);
        // If we already have courses displayed, don't show fatal error
        setCourses(prev => {
          if (prev.length > 0) {
            toast.error("Ошибка обновления курсов");
            return prev;
          }
          setError(err?.message || "Не удалось загрузить курсы");
          return prev;
        });
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    load();

    return () => {
      cancelled = true;
    };
  }, [organizationId, refreshKey, hasPreloadedData, parentReady, queryClient]);

  // Filtered courses
  const filteredCourses = useMemo(() => {
    const query = searchQuery.toLowerCase();
    const codeSearch = parseCourseCodeSearch(query);
    return courses.filter(course => {
      // Search filter
      if (query) {
        const matchesSearch =
          matchesClassifiedCourse(course.title, query, course.id, course.source_course_id) ||
          (!codeSearch && course.description?.toLowerCase().includes(query));
        if (!matchesSearch) return false;
      }

      // Status filter
      if (filter !== "all") {
        if (filter === "published" && !course.is_published) return false;
        if (filter === "draft" && course.is_published) return false;
      }

      // Category filter
      if (categoryFilter !== "all") {
        if (categoryFilter === "none") {
          if (course.category_id) return false;
        } else if (course.category_id !== categoryFilter) {
          return false;
        }
      }

      return true;
    });
  }, [courses, searchQuery, filter, categoryFilter]);

  const invalidateSummaryAndOverview = useCallback(() => {
    if (!organizationId) return;
    queryClient.invalidateQueries({ queryKey: qk.org.dashboardSummary(organizationId) });
    queryClient.invalidateQueries({ queryKey: qk.org.courseOverview(organizationId) });
  }, [organizationId, queryClient]);

  const invalidateCourseOverview = useCallback(() => {
    if (!organizationId) return;
    queryClient.invalidateQueries({ queryKey: qk.org.courseOverview(organizationId) });
  }, [organizationId, queryClient]);

  const create = useCallback(async (
    title: string,
    description?: string,
    categoryId?: string
  ): Promise<Course | null> => {
    if (!organizationId) return null;

    // "none" — служебное значение селекта «Без категории», в БД должен уйти null
    const safeCategoryId = categoryId && categoryId !== "none" ? categoryId : undefined;
    try {
      const course = await createCourse(organizationId, title, description, safeCategoryId);
      toast.success("Курс создан");
      setRefreshKey(prev => prev + 1);
      invalidateSummaryAndOverview();
      return course;
    } catch (error) {
      toast.error(courseCreationErrorMessage(error));
      return null;
    }
  }, [organizationId, invalidateSummaryAndOverview]);

  const update = useCallback(async (courseId: string, updates: Partial<Course>): Promise<boolean> => {
    const safeUpdates = (updates as any)?.category_id === "none"
      ? { ...updates, category_id: null }
      : updates;
    const success = await updateCourse(courseId, safeUpdates);
    if (success) {
      toast.success("Курс обновлён");
      setRefreshKey(prev => prev + 1);
      invalidateCourseOverview();
    } else {
      toast.error("Ошибка обновления курса");
    }
    return success;
  }, [invalidateCourseOverview]);

  const remove = useCallback(async (courseId: string): Promise<boolean> => {
    const success = await deleteCourse(courseId);
    if (success) {
      toast.success("Курс удалён");
      setRefreshKey(prev => prev + 1);
      invalidateSummaryAndOverview();
    } else {
      toast.error("Ошибка удаления курса");
    }
    return success;
  }, [invalidateSummaryAndOverview]);

  const publish = useCallback(async (courseId: string, isPublished: boolean): Promise<boolean> => {
    const success = await publishCourse(courseId, isPublished);
    if (success) {
      toast.success(isPublished ? "Курс опубликован" : "Курс снят с публикации");
      setRefreshKey(prev => prev + 1);
      invalidateCourseOverview();
    } else {
      toast.error("Ошибка изменения статуса публикации");
    }
    return success;
  }, [invalidateCourseOverview]);

  const duplicate = useCallback(async (courseId: string): Promise<Course | null> => {
    let course: Course | null;
    let practiceWarning = "";
    try {
      course = await duplicateCourse(courseId, undefined, message => { practiceWarning = message; });
    } catch (error) {
      if (!(error instanceof PracticeCopyError)) throw error;
      if (error.draftCreated) {
        setRefreshKey(prev => prev + 1);
        invalidateSummaryAndOverview();
      }
      toast.error(error.message);
      return null;
    }
    if (course) {
      if (practiceWarning) {
        toast.warning("Черновик создан. Проверьте тренажёры перед публикацией", {
          description: practiceWarning, duration: 12000,
        });
      } else {
        toast.success("Курс скопирован");
      }
      setRefreshKey(prev => prev + 1);
      invalidateSummaryAndOverview();
    } else {
      toast.error("Ошибка копирования курса");
    }
    return course;
  }, [invalidateSummaryAndOverview]);

  const createCat = useCallback(async (name: string, color: string): Promise<CourseCategory | null> => {
    if (!organizationId) return null;

    const category = await createCategory(organizationId, name, color);
    if (category) {
      toast.success("Категория создана");
      setRefreshKey(prev => prev + 1);
    } else {
      toast.error("Ошибка создания категории");
    }
    return category;
  }, [organizationId]);

  const updateCat = useCallback(async (categoryId: string, updates: Partial<CourseCategory>): Promise<boolean> => {
    const success = await updateCategory(categoryId, updates);
    if (success) {
      toast.success("Категория обновлена");
      setRefreshKey(prev => prev + 1);
    } else {
      toast.error("Ошибка обновления категории");
    }
    return success;
  }, []);

  const removeCat = useCallback(async (categoryId: string): Promise<boolean> => {
    const success = await deleteCategory(categoryId);
    if (success) {
      toast.success("Категория удалена");
      setRefreshKey(prev => prev + 1);
    } else {
      toast.error("Ошибка удаления категории");
    }
    return success;
  }, []);

  const refresh = useCallback(() => {
    setRefreshKey(prev => prev + 1);
  }, []);

  const updateCourseLocally = useCallback((courseId: string, updates: Partial<Course>) => {
    setCourses(prev => prev.map(course => 
      course.id === courseId ? { ...course, ...updates } : course
    ));
  }, []);

  const reorderCourses = useCallback(async (activeId: string, overId: string) => {
    const oldIndex = courses.findIndex(c => c.id === activeId);
    const newIndex = courses.findIndex(c => c.id === overId);
    if (oldIndex === -1 || newIndex === -1) return;

    const reordered = [...courses];
    const [moved] = reordered.splice(oldIndex, 1);
    reordered.splice(newIndex, 0, moved);
    setCourses(reordered);

    // Save to DB
    const updates = reordered.map((c, i) =>
      supabase.from("courses").update({ catalog_order: i } as any).eq("id", c.id)
    );
    await Promise.all(updates);
  }, [courses]);

  return {
    courses,
    categories,
    isLoading,
    error,
    filter,
    setFilter,
    categoryFilter,
    setCategoryFilter,
    searchQuery,
    setSearchQuery,
    viewMode,
    setViewMode,
    filteredCourses,
    create,
    update,
    remove,
    publish,
    duplicate,
    createCat,
    updateCat,
    removeCat,
    refresh,
    updateCourseLocally,
    reorderCourses,
  };
}
