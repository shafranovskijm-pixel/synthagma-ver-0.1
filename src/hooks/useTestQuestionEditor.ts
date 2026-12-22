import { useState, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { safeInvoke } from "@/utils/safeInvoke";
import { toast } from "sonner";
import { loadQuestionBanks, toQuestionRow } from "./course-builder/questionBank";
import { useExternalStorage } from "@/hooks/useExternalStorage";

export interface QuestionOption {
  text: string;
}

export interface TestQuestion {
  id: string;
  question: string;
  options: QuestionOption[];
  correct_answer: number;
  order_index: number;
  explanation?: string;
  image_url?: string | null;
  isNew?: boolean;
  isDeleted?: boolean;
}

interface UseTestQuestionEditorProps {
  lessonId: string;
  courseId: string | undefined;
  generatedQuestions?: Array<{
    question: string;
    options: string[];
    correctAnswer: number;
    explanation?: string;
  }>;
  onQuestionsProcessed?: () => void;
  onQuestionsChange?: (questions: TestQuestion[]) => void;
  initialQuestions?: TestQuestion[];
  onSaveQuestionBank?: () => Promise<boolean>;
}

export function useTestQuestionEditor({
  lessonId,
  courseId,
  generatedQuestions,
  onQuestionsProcessed,
  onQuestionsChange,
  initialQuestions,
  onSaveQuestionBank,
}: UseTestQuestionEditorProps) {
  // In the builder the lesson is the source of truth. An empty array is an
  // already loaded bank, not a reason to refetch or write back on mount.
  const controlled = initialQuestions !== undefined && !!onQuestionsChange;
  const [local, setLocal] = useState<TestQuestion[]>(initialQuestions ?? []);
  const questions = controlled ? initialQuestions : local;
  const [loading, setLoading] = useState(initialQuestions === undefined);
  const [error, setError] = useState("");
  const isLoading = initialQuestions === undefined && loading;
  const loadError = initialQuestions === undefined ? error : "";
  const [isSaving, setIsSaving] = useState(false);
  const [generatingExplanationId, setGeneratingExplanationId] = useState<string | null>(null);
  const [uploadingImageId, setUploadingImageId] = useState<string | null>(null);
  const { uploadFile } = useExternalStorage();
  const latest = useRef({ questions, lessonId, courseId, onQuestionsChange });
  latest.current = { questions, lessonId, courseId, onQuestionsChange };

  function setQuestions(update: (prev: TestQuestion[]) => TestQuestion[]) {
    const state = latest.current;
    if (state.lessonId !== lessonId || state.courseId !== courseId) return;
    const next = update(state.questions);
    state.questions = next;
    if (!controlled) setLocal(next);
    state.onQuestionsChange?.(next);
  }

  const hasInitial = initialQuestions !== undefined;
  useEffect(() => {
    if (hasInitial) {
      if (!controlled) setLocal(initialQuestions);
      return;
    }
    let cancelled = false;
    setLocal([]);
    setError("");
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(lessonId)) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const fetchQuestions = async () => {
      try {
        const query = supabase.from("lessons").select("id").eq("id", lessonId);
        if (courseId) query.eq("course_id", courseId);
        const { data, error } = await query.maybeSingle();
        if (cancelled) return;
        if (error || data?.id !== lessonId) throw new Error("Урок не подтверждён");
        const banks = await loadQuestionBanks([lessonId], () => !cancelled);
        if (!cancelled) setLocal(banks[lessonId] ?? []);
      } catch {
        if (!cancelled) setError("Не удалось загрузить все вопросы теста. Откройте курс повторно.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void fetchQuestions();
    return () => { cancelled = true; };
  }, [lessonId, courseId, hasInitial, controlled]);

  const processed = useRef<typeof generatedQuestions>();
  useEffect(() => {
    if (!generatedQuestions?.length) { processed.current = undefined; return; }
    if (isLoading || loadError || generatedQuestions === processed.current) return;
    processed.current = generatedQuestions;
    setQuestions(prev => {
      const start = prev.reduce((next, q) => Math.max(next, q.order_index + 1), 0);
      const added = generatedQuestions.map((q, index) => ({
        id: crypto.randomUUID(), question: q.question,
        options: q.options.map(text => ({ text })),
        correct_answer: q.correctAnswer, order_index: start + index,
        explanation: q.explanation || undefined, isNew: true,
      }));
      return [...prev, ...added];
    });
    onQuestionsProcessed?.();
    toast.success(`Добавлено ${generatedQuestions.length} вопросов`);
  }, [generatedQuestions, isLoading, loadError]);

  const addQuestion = () => {
    setQuestions(prev => [...prev, {
      id: crypto.randomUUID(), question: "",
      options: [{ text: "" }, { text: "" }, { text: "" }, { text: "" }],
      correct_answer: 0, order_index: prev.reduce((next, q) => Math.max(next, q.order_index + 1), 0),
      explanation: "", image_url: null, isNew: true,
    }]);
  };

  const updateQuestion = (id: string, updates: Partial<TestQuestion>) => {
    setQuestions(prev => prev.map(q => q.id === id ? { ...q, ...updates } : q));
  };

  const updateOption = (questionId: string, optionIndex: number, text: string) => {
    setQuestions(prev => prev.map(q => {
      if (q.id === questionId) {
        const newOptions = [...q.options];
        newOptions[optionIndex] = { text };
        return { ...q, options: newOptions };
      }
      return q;
    }));
  };

  const addOption = (questionId: string) => {
    setQuestions(prev => prev.map(q => {
      if (q.id === questionId && q.options.length < 10) return { ...q, options: [...q.options, { text: "" }] };
      return q;
    }));
  };

  const removeOption = (questionId: string, optionIndex: number) => {
    setQuestions(prev => prev.map(q => {
      if (q.id === questionId && q.options.length > 2) {
        const newOptions = q.options.filter((_, i) => i !== optionIndex);
        let newCorrect = q.correct_answer;
        if (optionIndex === q.correct_answer) newCorrect = 0;
        else if (optionIndex < q.correct_answer) newCorrect = q.correct_answer - 1;
        return { ...q, options: newOptions, correct_answer: newCorrect };
      }
      return q;
    }));
  };

  const deleteQuestion = (id: string) => {
    setQuestions(prev => prev.map(q => q.id === id ? { ...q, isDeleted: true } : q));
  };

  const handleImageUpload = async (questionId: string, file: File) => {
    if (!file.type.startsWith("image/")) { toast.error("Выберите изображение"); return; }
    if (file.size > 5 * 1024 * 1024) { toast.error("Максимальный размер 5 МБ"); return; }
    setUploadingImageId(questionId);
    try {
      const fileExt = file.name.split(".").pop();
      const fileName = `question-images/${questionId}-${Date.now()}.${fileExt}`;
      const result = await uploadFile(file, "course-files", fileName);
      if (!result) throw new Error("Ошибка загрузки файла");
      updateQuestion(questionId, { image_url: result.url });
      toast.success("Изображение загружено");
    } catch (error: any) {
      console.error("Error uploading image:", error);
      toast.error("Ошибка загрузки: " + (error.message || "Попробуйте позже"));
    } finally { setUploadingImageId(null); }
  };

  const removeImage = (questionId: string) => updateQuestion(questionId, { image_url: null });

  const generateExplanation = async (questionId: string) => {
    const question = questions.find(q => q.id === questionId);
    if (!question || !question.question.trim()) { toast.error("Сначала заполните вопрос"); return; }
    if (question.options.filter(o => o.text.trim()).length < 2) { toast.error("Добавьте минимум 2 варианта ответа"); return; }
    if (question.correct_answer === null || question.correct_answer === undefined) { toast.error("Сначала отметьте правильный ответ"); return; }
    setGeneratingExplanationId(questionId);
    try {
      const { data, error } = await safeInvoke<any>("generate-explanation", {
        body: { question: question.question, options: question.options.map(o => o.text), correctAnswer: question.correct_answer },
      });
      if (error) throw error;
      if (latest.current.questions.find(q => q.id === questionId) !== question) {
        toast.error("Вопрос изменился. Проверьте его перед повторной генерацией.");
        return;
      }
      if (data.explanation) { updateQuestion(questionId, { explanation: data.explanation }); toast.success("Пояснение сгенерировано"); }
    } catch (error: any) {
      console.error("Error generating explanation:", error);
      toast.error("Ошибка генерации: " + (error.message || "Попробуйте позже"));
    } finally { setGeneratingExplanationId(null); }
  };

  const saveQuestions = async (): Promise<boolean> => {
    if (isLoading || loadError || isSaving) return false;
    if (onSaveQuestionBank) {
      setIsSaving(true);
      try {
        const ok = await onSaveQuestionBank();
        if (ok) toast.success("Вопросы сохранены");
        else toast.error("Вопросы не сохранены. Проверьте курс и повторите сохранение.");
        return ok;
      } finally { setIsSaving(false); }
    }
    if (!courseId) { toast.error("Сначала сохраните курс"); return false; }
    const activeQuestions = questions.filter(q => !q.isDeleted);
    for (const q of activeQuestions) {
      if (!q.question.trim()) { toast.error("Заполните текст вопроса"); return false; }
      if (q.options.filter(o => o.text.trim()).length < 2) { toast.error("Добавьте минимум 2 варианта ответа"); return false; }
    }
    setIsSaving(true);
    try {
      const { data: lesson, error: lessonError } = await supabase.from("lessons").select("id").eq("id", lessonId).eq("course_id", courseId).maybeSingle();
      if (lessonError) throw lessonError;
      if (!lesson) {
        toast.error("Не удалось подтвердить урок. Сначала сохраните курс.");
        return false;
      }
      const rows = activeQuestions.map(q => toQuestionRow(lessonId, q));
      for (const q of questions.filter(q => q.isDeleted && !q.isNew)) {
        const { error } = await supabase.from("test_questions").delete().eq("id", q.id).eq("lesson_id", lessonId);
        if (error) throw error;
      }
      for (let i = 0; i < activeQuestions.length; i++) {
        const q = activeQuestions[i];
        const { data: saved, error } = await supabase.from("test_questions").upsert([rows[i]], { onConflict: "id" }).select("id, lesson_id").single();
        if (error) throw error;
        if (saved?.id !== q.id || saved.lesson_id !== lessonId) throw new Error("Запись вопроса не подтверждена");
      }
      if (latest.current.questions === questions) setQuestions(() => activeQuestions.map((q, i) => ({
        ...q, options: rows[i].options, correct_answer: rows[i].correct_answer, isNew: false,
      })));
      toast.success("Вопросы сохранены");
      return true;
    } catch (error: any) {
      console.error("Error saving questions:", error);
      toast.error("Ошибка сохранения вопросов: " + error.message);
      return false;
    } finally { setIsSaving(false); }
  };

  const visibleQuestions = questions.filter(q => !q.isDeleted);

  return {
    questions, visibleQuestions, isLoading, loadError, isSaving,
    generatingExplanationId, uploadingImageId,
    addQuestion, updateQuestion, updateOption, addOption, removeOption,
    deleteQuestion, handleImageUpload, removeImage, generateExplanation, saveQuestions,
  };
}
