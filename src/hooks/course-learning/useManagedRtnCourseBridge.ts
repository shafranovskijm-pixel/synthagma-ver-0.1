import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { getManagedRtnCourseManagement, getManagedRtnCourseUnit, type ManagedCourseScope, type ManagedLearningScope } from "@/api/rtn-course-bridge";
import { holdOrdinaryRtnTest, isManagedRtnOrganization } from "@/lib/managedRtnCourseDiscovery";
import type { ManagedRtnLearnerMetadata, ManagedRtnManagement } from "@/types/rtn-course-bridge";

interface BridgeInput {
  actorId: string | null;
  actorRole: string | null;
  courseId: string | null;
  organizationId: string | null;
  enrollmentId: string | null;
  epoch: string | null;
  ordinaryReady: boolean;
  offline: boolean;
  preview: boolean;
  libraryOpen: boolean;
  viewGeneration: number;
  routeKey: string;
  lessonId: string | null;
  lessonType: string | null;
  isCurrent: () => boolean;
  refreshProgress: () => Promise<void>;
}

export class ManagedRtnStaleView extends Error {
  constructor() { super("Учебный контекст изменился. Повторно откройте тест в текущем курсе."); }
}

export function useManagedRtnCourseBridge(input: BridgeInput) {
  const mode = input.preview ? "staff_preview" : "learner";
  const discovery = isManagedRtnOrganization(input.organizationId);
  const identity = JSON.stringify([input.actorId, input.actorRole, input.courseId, input.organizationId, input.enrollmentId, input.epoch,
    input.ordinaryReady, input.offline, input.preview, input.libraryOpen, input.viewGeneration, input.routeKey]);
  const identityRef = useRef({ key: identity, generation: 0 });
  if (identityRef.current.key !== identity) identityRef.current = { key: identity, generation: identityRef.current.generation + 1 };
  const authority = identityRef.current;
  const mounted = useRef(true);
  const currentInput = useRef(input);
  currentInput.current = input;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const isCurrent = () => mounted.current && identityRef.current === authority && currentInput.current.isCurrent();
  const scope: ManagedCourseScope | null = input.courseId && input.organizationId ? { courseId: input.courseId, organizationId: input.organizationId } : null;
  const learningScope: ManagedLearningScope | null = scope && input.enrollmentId && input.epoch !== null
    ? { ...scope, enrollmentId: input.enrollmentId, epoch: input.epoch } : null;
  const enabled = discovery && !!input.actorId && !!scope && input.ordinaryReady && !input.offline && !input.libraryOpen
    && (mode === "learner" ? input.actorRole === "student" && !!learningScope : !!input.actorRole && input.actorRole !== "student");
  const query = useQuery<ManagedRtnLearnerMetadata | ManagedRtnManagement>({
    queryKey: ["managed-rtn-course", identity, authority.generation],
    enabled,
    queryFn: async () => {
      if (!enabled || !isCurrent()) throw new ManagedRtnStaleView();
      const data = mode === "learner" ? await getManagedRtnCourseUnit(learningScope!) : await getManagedRtnCourseManagement(scope!);
      if (!isCurrent()) throw new ManagedRtnStaleView();
      return data;
    },
    retry: false, staleTime: 0, gcTime: 0, refetchOnWindowFocus: true,
  });
  const data = enabled && isCurrent() && !query.isError ? query.data : undefined;
  const learner = data && "enrollment" in data ? data : null;
  const management = data && "can_assign" in data ? data : null;
  const unit = learner?.unit ?? null;
  const passport = unit ?? management?.binding ?? null;
  const resolved = !!data;
  const replacementRequired = data?.replacement_required ?? false;
  const testLessonId = data?.test_lesson_id ?? null;
  const accessConfirmed = !!learner && !!unit && learner.course_published && unit.state !== "entitlement_denied" && unit.state !== "course_unpublished" && !query.isFetching;
  const accessRef = useRef(accessConfirmed);
  accessRef.current = accessConfirmed;
  return {
    discovery, mode, scope, learningScope, actorId: input.actorId,
    scopeKey: JSON.stringify([identity, authority.generation]),
    isCurrent, canReadTraining: () => isCurrent() && accessRef.current,
    unit, passport, learner, management, resolved, serviceEnabled: data?.service_enabled ?? false,
    checking: enabled && query.isFetching, error: enabled ? query.error : null, offline: input.offline,
    refetch: async () => { if (enabled && isCurrent()) await query.refetch(); },
    refreshProgress: async () => { if (mode === "learner" && isCurrent()) await currentInput.current.refreshProgress(); },
    blockOrdinaryTest: holdOrdinaryRtnTest({ organizationId: input.organizationId, lessonId: input.lessonId, lessonType: input.lessonType,
      resolved, replacementRequired, testLessonId }),
  };
}

export type ManagedRtnCourseBridge = ReturnType<typeof useManagedRtnCourseBridge>;
