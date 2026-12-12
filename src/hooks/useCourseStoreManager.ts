import { useState, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { safeInvoke } from "@/utils/safeInvoke";
import { toast } from "sonner";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { showLimitToast } from "@/utils/limitToast";
import { isPlatformCourseListing } from "@/lib/platformCourseCatalog";
import { matchesClassifiedCourse } from "@/lib/courseClassification";
import type { CourseCatalogReadScope } from "@/lib/publicCourseExplorer";
import { acquireAndRefreshOwnFreeCourse, type ConfirmedFreeCourseReceipt } from "@/lib/freeCourseReceipt";
import {
  MarketplacePurchaseError,
  purchaseMarketplaceCourse,
} from "@/api/marketplacePurchase";
import {
  fetchCatalog as _fetchCatalog,
  fetchMyCourses as _fetchMyCourses,
  fetchOrders as _fetchOrders,
  fetchAvailableCourses as _fetchAvailableCourses,
  fetchCourseRequests as _fetchCourseRequests,
  fetchDbCategories as _fetchDbCategories,
  handleAddToMarketplace as _handleAddToMarketplace,
  handleToggleActive as _handleToggleActive,
  handleDeleteFromMarketplace as _handleDeleteFromMarketplace,
  handleEditCourse as _handleEditCourse,
} from "./useCourseStoreFetch";

interface Course {
  id: string;
  title: string;
  description?: string | null;
  duration?: string | null;
}

interface MarketplaceCourse {
  id: string;
  course_id: string;
  organization_id: string | null;
  price_student: number;
  price_organization: number;
  is_active: boolean;
  is_validated?: boolean;
  description_short: string | null;
  preview_image_url: string | null;
  created_at: string;
  course?: {
    id: string;
    organization_id?: string | null;
    title: string;
    description?: string | null;
    duration?: string | null;
    cover_image_url?: string | null;
    is_published?: boolean;
    hidden_from_catalog?: boolean;
    category?: { hidden_from_catalog: boolean } | null;
  };
  organization?: { name: string };
}

interface MarketplaceOrder {
  id: string;
  marketplace_course_id: string;
  buyer_user_id: string | null;
  buyer_organization_id: string | null;
  buyer_type: string;
  status: string;
  price: number;
  students_count: number;
  notes: string | null;
  payment_method: string | null;
  created_at: string;
  marketplace_course?: {
    id: string;
    course_id: string;
    organization_id: string;
    price_student: number;
    price_organization: number;
    is_active: boolean;
    description_short: string | null;
    preview_image_url: string | null;
    created_at: string;
    course?: { id: string; title: string };
    organization?: { name: string };
  };
}

interface CourseRequest {
  id: string;
  organization_id: string | null;
  user_id: string;
  title: string;
  description: string | null;
  budget_min: number | null;
  budget_max: number | null;
  students_count: number | null;
  contact_email: string | null;
  contact_phone: string | null;
  status: string;
  created_at: string;
}

export type { Course, MarketplaceCourse, MarketplaceOrder, CourseRequest };

interface UseCourseStoreManagerProps {
  organizationId: string;
  userRole?: 'organization' | 'student';
  userId?: string;
  onOwnFreeCourseReceived?: (receipt: ConfirmedFreeCourseReceipt) => void;
}

export function useCourseStoreManager({ organizationId, userRole = 'organization', userId, onOwnFreeCourseReceived }: UseCourseStoreManagerProps) {
  const { checkLimit, refetch: refetchLimits } = useSubscriptionLimits(organizationId);
  const liveReceiptContext = useRef({ active: false, organizationId, userId, onOwnFreeCourseReceived });
  liveReceiptContext.current.organizationId = organizationId;
  liveReceiptContext.current.userId = userId;
  liveReceiptContext.current.onOwnFreeCourseReceived = onOwnFreeCourseReceived;
  useEffect(() => {
    liveReceiptContext.current.active = true;
    return () => { liveReceiptContext.current.active = false; };
  }, []);
  const [activeTab, setActiveTab] = useState<'catalog' | 'my-courses' | 'orders' | 'my-orders' | 'requests'>('catalog');
  const [isLoadingCurrent, setIsLoading] = useState(true);
  const [catalogCourses, setCatalogCourses] = useState<MarketplaceCourse[]>([]);
  const [catalogReadScope, setCatalogReadScope] = useState<CourseCatalogReadScope | null>(null);
  const catalogLoadVersion = useRef(0);
  const [catalogLoadFailed, setCatalogLoadFailed] = useState(false);
  const [loadContext, setLoadContext] = useState<{ organizationId: string; userId?: string } | null>(null);
  const isLoading = isLoadingCurrent || !loadContext
    || loadContext.organizationId !== organizationId || loadContext.userId !== userId;
  const [myCourses, setMyCourses] = useState<MarketplaceCourse[]>([]);
  const [myOrders, setMyOrders] = useState<MarketplaceOrder[]>([]);
  const [receivedOrders, setReceivedOrders] = useState<MarketplaceOrder[]>([]);
  const [availableCourses, setAvailableCourses] = useState<Course[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [dbCategories, setDbCategories] = useState<{ id: string; name: string; order_index: number | null; parent_type: string | null }[]>([]);

  // Add course to marketplace
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [selectedCourseToAdd, setSelectedCourseToAdd] = useState("");
  const [shortDescription, setShortDescription] = useState("");
  const [priceStudent, setPriceStudent] = useState(0);
  const [priceOrganization, setPriceOrganization] = useState(0);
  const [isAdding, setIsAdding] = useState(false);

  // Order dialog
  const [showOrderDialog, setShowOrderDialog] = useState(false);
  const [selectedCourseForOrder, setSelectedCourseForOrder] = useState<MarketplaceCourse | null>(null);
  const [orderNotes, setOrderNotes] = useState("");
  const [studentsCount, setStudentsCount] = useState(1);
  const [isOrdering, setIsOrdering] = useState(false);
  const [showSuccessDialog, setShowSuccessDialog] = useState(false);

  // Edit dialog
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [editingCourse, setEditingCourse] = useState<MarketplaceCourse | null>(null);

  // Order details dialog
  const [showOrderDetailsDialog, setShowOrderDetailsDialog] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<MarketplaceOrder | null>(null);

  // Course requests
  const [courseRequests, setCourseRequests] = useState<CourseRequest[]>([]);
  const [showRequestDialog, setShowRequestDialog] = useState(false);
  const [requestTitle, setRequestTitle] = useState("");
  const [requestDescription, setRequestDescription] = useState("");
  const [requestBudgetMin, setRequestBudgetMin] = useState("");
  const [requestBudgetMax, setRequestBudgetMax] = useState("");
  const [requestStudentsCount, setRequestStudentsCount] = useState("1");
  const [isSubmittingRequest, setIsSubmittingRequest] = useState(false);

  // Propose course dialog
  const [showProposeDialog, setShowProposeDialog] = useState(false);
  const [selectedRequest, setSelectedRequest] = useState<CourseRequest | null>(null);
  const [selectedCourseToPropose, setSelectedCourseToPropose] = useState("");
  const [proposeMessage, setProposeMessage] = useState("");
  const [isProposing, setIsProposing] = useState(false);

  useEffect(() => {
    void fetchData();
    return () => { catalogLoadVersion.current += 1; };
  }, [organizationId, userId]);

  const fetchData = async () => {
    const version = ++catalogLoadVersion.current;
    let receivedCatalog = false;
    const scope = { organizationId, userId, requestVersion: version };
    const isCurrent = () => version === catalogLoadVersion.current && liveReceiptContext.current.active
      && organizationId === liveReceiptContext.current.organizationId && userId === liveReceiptContext.current.userId;
    function currentReceiver<T>(receive: (value: T) => void) {
      return (value: T) => { if (isCurrent()) receive(value); };
    }
    setLoadContext({ organizationId, userId });
    setIsLoading(true);
    setCatalogReadScope(null);
    setCatalogLoadFailed(false);
    setCatalogCourses([]);
    try {
      await Promise.all([
        _fetchCatalog(organizationId, rows => {
          if (!isCurrent()) return;
          receivedCatalog = true;
          setCatalogCourses(rows);
          setCatalogReadScope(scope);
          setCatalogLoadFailed(false);
        }),
        _fetchMyCourses(organizationId, currentReceiver(setMyCourses)),
        _fetchOrders(organizationId, userId, currentReceiver(setReceivedOrders), currentReceiver(setMyOrders)),
        _fetchAvailableCourses(organizationId, currentReceiver(setAvailableCourses)),
        _fetchCourseRequests(currentReceiver(setCourseRequests)),
        _fetchDbCategories(currentReceiver(setDbCategories)),
      ]);
    } catch (error) {
      if (isCurrent()) console.error('Error fetching data:', error);
    } finally {
      if (isCurrent()) { setCatalogLoadFailed(!receivedCatalog); setIsLoading(false); }
    }
  };

  const fetchCourseRequestsLocal = async () => _fetchCourseRequests(setCourseRequests);

  const handleSubmitRequest = async () => {
    if (!requestTitle.trim()) { toast.error('Введите заголовок объявления'); return; }
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { toast.error('Необходимо авторизоваться'); return; }
    setIsSubmittingRequest(true);
    try {
      const { error } = await supabase.from('course_requests').insert({
        user_id: user.id, organization_id: organizationId,
        title: requestTitle.trim(), description: requestDescription.trim() || null,
        budget_min: requestBudgetMin ? parseInt(requestBudgetMin) : null,
        budget_max: requestBudgetMax ? parseInt(requestBudgetMax) : null,
        students_count: parseInt(requestStudentsCount) || 1, status: 'active',
      });
      if (error) throw error;
      toast.success('Объявление опубликовано!');
      setShowRequestDialog(false);
      setRequestTitle(""); setRequestDescription(""); setRequestBudgetMin(""); setRequestBudgetMax(""); setRequestStudentsCount("1");
      fetchCourseRequestsLocal();
    } catch (error: any) {
      console.error('Error creating request:', error);
      toast.error('Ошибка при публикации объявления');
    } finally { setIsSubmittingRequest(false); }
  };

  const handleProposeCourse = async () => {
    if (!selectedCourseToPropose || !selectedRequest) { toast.error('Выберите курс для предложения'); return; }
    const selectedCourse = myCourses.find(c => c.id === selectedCourseToPropose);
    if (!selectedCourse) { toast.error('Курс не найден'); return; }
    setIsProposing(true);
    try {
      toast.success(`Предложение отправлено! Курс "${selectedCourse.course?.title}" предложен автору объявления "${selectedRequest.title}"`);
      setShowProposeDialog(false); setSelectedRequest(null); setSelectedCourseToPropose(""); setProposeMessage("");
    } catch (error: any) {
      console.error('Error proposing course:', error);
      toast.error('Ошибка при отправке предложения');
    } finally { setIsProposing(false); }
  };

  const resetAddForm = () => { setSelectedCourseToAdd(""); setShortDescription(""); setPriceStudent(0); setPriceOrganization(0); };

  const handleAddToMarketplace = async () => {
    await _handleAddToMarketplace(selectedCourseToAdd, organizationId, priceStudent, priceOrganization, shortDescription, {
      setIsAdding, onSuccess: () => { setShowAddDialog(false); resetAddForm(); fetchData(); }
    });
  };

  const handleToggleActive = async (course: MarketplaceCourse) => {
    await _handleToggleActive(course, () => _fetchMyCourses(organizationId, setMyCourses));
  };

  const handleDeleteFromMarketplace = async (courseId: string) => {
    await _handleDeleteFromMarketplace(courseId, fetchData);
  };

  const handleOrder = async () => {
    if (!selectedCourseForOrder) return;

    // The current Beta store delivers a cloned course to an organization.
    // Student-specific delivery needs a separate enrollment transaction.
    if (userRole !== 'organization') {
      toast.error('Покупка для ученика пока недоступна в Beta-версии магазина');
      return;
    }
    
    // Keep the local check for immediate UX feedback. The RPC repeats the
    // authoritative quota decision in the same transaction as course INSERT.
    const limitResult = checkLimit('course');
    if (!limitResult.allowed) {
      showLimitToast(limitResult, refetchLimits);
      return;
    }
    
    setIsOrdering(true);
    try {
      const { data: { user: currentUser } } = await supabase.auth.getUser();
      const ownFree = isPlatformCourseListing(selectedCourseForOrder);
      const receiptActorId = userId;
      const isCurrentReceipt = () => !!receiptActorId && liveReceiptContext.current.active
        && liveReceiptContext.current.organizationId === organizationId
        && liveReceiptContext.current.userId === receiptActorId && currentUser?.id === receiptActorId;
      if (ownFree && !isCurrentReceipt()) return;
      const acquire = () => purchaseMarketplaceCourse({
        marketplaceCourseId: selectedCourseForOrder.id,
        organizationId,
        studentsCount,
        notes: orderNotes,
      });
      const result = ownFree ? await acquireAndRefreshOwnFreeCourse({
        listing: selectedCourseForOrder, actorId: receiptActorId!, organizationId, isCurrent: isCurrentReceipt, acquire,
        onConfirmed: receipt => liveReceiptContext.current.onOwnFreeCourseReceived?.(receipt),
      }) : { receipt: await acquire(), current: true };
      const purchaseResult = result.receipt;

      // Only mounted presentation is refreshed. Delivery notification below keeps its existing server-authorized path.
      if (!ownFree || isCurrentReceipt()) {
        refetchLimits();
        try {
          if (typeof window !== 'undefined' && organizationId) {
            window.dispatchEvent(new CustomEvent('org-courses-refresh', { detail: { organizationId } }));
          }
        } catch { /* ignore */ }
      }

      try {
        let buyerName = 'Неизвестный';
        let buyerEmail = '';
        const { data: org } = await supabase
          .from('organizations')
          .select('name, email')
          .eq('id', organizationId)
          .single();
        buyerName = org?.name || 'Организация';
        buyerEmail = org?.email || '';

        const courseName = selectedCourseForOrder.course?.title || 'Курс';

        // Create org notification for seller
        await supabase.from("org_notifications").insert({
          type: "order",
          title: `Новый заказ: ${courseName}`,
          message: `${buyerName} (${buyerEmail}) оформил заказ на курс "${courseName}" — ${studentsCount} уч.`,
          organization_id: selectedCourseForOrder.organization_id,
          related_id: purchaseResult.orderId,
          user_id: currentUser?.id || userId || '',
        });

        await safeInvoke('notify-course-order', {
          body: {
            orderId: purchaseResult.orderId, courseName,
            buyerName, buyerType: userRole,
            studentsCount,
            price: purchaseResult.price, notes: orderNotes || undefined,
            sellerOrganizationId: selectedCourseForOrder.organization_id,
          },
        });
      } catch (notifyError) { console.error('Failed to send notification:', notifyError); }

      if (ownFree && !isCurrentReceipt()) return;
      setShowOrderDialog(false); setShowSuccessDialog(true); setOrderNotes(""); setStudentsCount(1); _fetchOrders(organizationId, userId, setReceivedOrders, setMyOrders);
    } catch (error: any) {
      console.error('Error creating order:', error);
      toast.error(
        error instanceof MarketplacePurchaseError
          ? error.message
          : 'Ошибка при добавлении курса',
      );
    } finally { setIsOrdering(false); }
  };

  const handleUpdateOrderStatus = async (orderId: string, newStatus: string) => {
    try {
      const updateData: any = { status: newStatus };
      if (newStatus === 'paid') updateData.paid_at = new Date().toISOString();
      const { error } = await supabase.from('marketplace_orders').update(updateData).eq('id', orderId);
      if (error) throw error;

      if (selectedOrder && ['approved', 'paid', 'completed', 'cancelled'].includes(newStatus)) {
        try {
          await safeInvoke('notify-order-status', {
            body: {
              orderId, newStatus,
              courseName: selectedOrder.marketplace_course?.course?.title || 'Курс',
              sellerName: selectedOrder.marketplace_course?.organization?.name || 'Продавец',
              buyerUserId: selectedOrder.buyer_user_id,
              buyerOrganizationId: selectedOrder.buyer_organization_id,
              buyerType: selectedOrder.buyer_type, price: selectedOrder.price,
            },
          });
        } catch (notifyError) { console.error('Failed to send status notification:', notifyError); }
      }

      toast.success('Статус заявки обновлён'); _fetchOrders(organizationId, userId, setReceivedOrders, setMyOrders); setShowOrderDetailsDialog(false);
    } catch (error) { console.error('Error updating order:', error); toast.error('Ошибка при обновлении статуса'); }
  };

  const handleEditCourse = async () => {
    if (!editingCourse) return;
    try {
      const { error } = await supabase.from('marketplace_courses').update({
        price_student: editingCourse.price_student,
        price_organization: editingCourse.price_organization,
        description_short: editingCourse.description_short,
      }).eq('id', editingCourse.id);
      if (error) throw error;
      toast.success('Курс обновлён'); setShowEditDialog(false); _fetchMyCourses(organizationId, setMyCourses);
    } catch (error) { console.error('Error updating course:', error); toast.error('Ошибка при обновлении'); }
  };

  const filteredCatalog = catalogCourses.filter(c =>
    (c.course && matchesClassifiedCourse(c.course.title, searchQuery, c.course.id)) ||
    c.organization?.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const extractShortTitle = (title: string | undefined): string => {
    if (!title) return "";
    const dashIndex = title.indexOf(" — ");
    return dashIndex > 0 ? title.substring(dashIndex + 3) : title;
  };

  // Group catalog by DB categories (from course_categories table, ordered by order_index)
  const groupedCatalog: { category: string; badge: string; courses: MarketplaceCourse[]; subGroups?: { category: string; courses: MarketplaceCourse[] }[] }[] = (() => {
    // Map courses by their category_id
    const byCatId = new Map<string, MarketplaceCourse[]>();
    const uncategorized: MarketplaceCourse[] = [];
    for (const c of filteredCatalog) {
      const catId = (c.course as any)?.category_id;
      if (catId) {
        if (!byCatId.has(catId)) byCatId.set(catId, []);
        byCatId.get(catId)!.push(c);
      } else {
        uncategorized.push(c);
      }
    }

    const programTypes = [
      { category: "Повышение квалификации", badge: "ДПО" },
      { category: "Профессиональная переподготовка", badge: "ДПО" },
      { category: "Охрана труда / Пожарная безопасность", badge: "ОТ / ПБ" },
      { category: "Рабочие профессии", badge: "ПО" },
    ];

    return programTypes.map(pt => {
      const ptCategories = dbCategories.filter(
        cat => (cat.parent_type || "Повышение квалификации") === pt.category
      );
      const subGroups = ptCategories.map(cat => ({
        category: cat.name,
        courses: byCatId.get(cat.id) || [],
      }));
      const courses = subGroups.flatMap(g => g.courses);
      if (pt.category === "Повышение квалификации") {
        courses.push(...uncategorized);
      }
      return { ...pt, courses, subGroups };
    });
  })();

  return {
    activeTab, setActiveTab,
    isLoading, searchQuery, setSearchQuery,
    catalogCourses, catalogReadScope, catalogLoadFailed, refreshCatalog: fetchData, filteredCatalog, groupedCatalog, extractShortTitle, myCourses, myOrders, receivedOrders, availableCourses, courseRequests,
    // Add dialog
    showAddDialog, setShowAddDialog, selectedCourseToAdd, setSelectedCourseToAdd,
    shortDescription, setShortDescription,
    priceStudent, setPriceStudent, priceOrganization, setPriceOrganization,
    isAdding, handleAddToMarketplace,
    // Order dialog
    showOrderDialog, setShowOrderDialog, selectedCourseForOrder, setSelectedCourseForOrder,
    orderNotes, setOrderNotes, studentsCount, setStudentsCount, isOrdering, handleOrder,
    showSuccessDialog, setShowSuccessDialog,
    // Edit dialog
    showEditDialog, setShowEditDialog, editingCourse, setEditingCourse, handleEditCourse,
    // Order details
    showOrderDetailsDialog, setShowOrderDetailsDialog, selectedOrder, setSelectedOrder, handleUpdateOrderStatus,
    // Toggle/delete
    handleToggleActive, handleDeleteFromMarketplace,
    // Requests
    showRequestDialog, setShowRequestDialog, requestTitle, setRequestTitle,
    requestDescription, setRequestDescription, requestBudgetMin, setRequestBudgetMin,
    requestBudgetMax, setRequestBudgetMax, requestStudentsCount, setRequestStudentsCount,
    isSubmittingRequest, handleSubmitRequest,
    // Propose
    showProposeDialog, setShowProposeDialog, selectedRequest, setSelectedRequest,
    selectedCourseToPropose, setSelectedCourseToPropose, proposeMessage, setProposeMessage,
    isProposing, handleProposeCourse,
    userRole,
  };
}
