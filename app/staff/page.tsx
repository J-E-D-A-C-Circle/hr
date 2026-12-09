"use client";

import React, { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { expandStationFilter, normalizeStation, type StationHierarchyItem } from "@/lib/stations";
import SidebarLayout from "@/components/SidebarLayout";
import AddStaffModal from "@/components/AddStaffModal";
import StatusBadge from "@/components/StatusBadge";
import RenewModal from "@/components/RenewModal";
import TerminateModal from "@/components/TerminateModal";
import ReinstateModal from "@/components/ReinstateModal";
import ValidateStaffModal from "@/components/ValidateStaffModal";
import MergeDuplicateModal from "@/components/MergeDuplicateModal";
import ViewStaffDetailModal from "@/components/ViewStaffDetailModal";
import EditStaffModal from "@/components/EditStaffModal";
import MySubmissionsModal from "@/components/MySubmissionsModal";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import {
  Search,
  Filter,
  UserPlus,
  RefreshCw,
  UserX,
  UserCheck,
  Archive,
  Eye,
  Building,
  Calendar,
  AlertTriangle,
  ChevronDown,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  CheckCircle2,
  AlertCircle,
  GitMerge,
  Trash2,
  Download,
  FileSpreadsheet,
  Clock,
  XCircle,
  ShieldCheck as ShieldCheckIcon,
  Pencil,
  CreditCard,
} from "lucide-react";
import { formatDateReadable } from "@/lib/status";
import ConfirmModal from "@/components/ConfirmModal";
import Toast from "@/components/Toast";
import { useOperatingYear } from "@/components/YearContext";

export default function StaffListPage() {
  const { activeYear } = useOperatingYear();
  const [staffList, setStaffList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // User session state
  const [currentUserRole, setCurrentUserRole] = useState<string>("HR Officer");
  const [currentUserName, setCurrentUserName] = useState<string>("Admin");

  // Filters state
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [stationHierarchy, setStationHierarchy] = useState<StationHierarchyItem[]>([]);
  const [approvalTab, setApprovalTab] = useState<"all" | "approved" | "pending" | "rejected">("all");
  const [sortBy, setSortBy] = useState<"name" | "endDate" | "days" | "id">("id");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");

  // Modal states
  const [renewTarget, setRenewTarget] = useState<any | null>(null);
  const [terminateTarget, setTerminateTarget] = useState<any | null>(null);
  const [reinstateTarget, setReinstateTarget] = useState<any | null>(null);
  const [validateTarget, setValidateTarget] = useState<any | null>(null);
  const [mergeTarget, setMergeTarget] = useState<any | null>(null);
  const [viewStaffTarget, setViewStaffTarget] = useState<any | null>(null);
  const [editStaffTarget, setEditStaffTarget] = useState<any | null>(null);
  const [showAddStaffModal, setShowAddStaffModal] = useState(false);
  const [showSubmissionsModal, setShowSubmissionsModal] = useState(false);

  // Bulk Renew selection state
  const [selectedStaffIds, setSelectedStaffIds] = useState<number[]>([]);
  const [bulkRenewing, setBulkRenewing] = useState(false);
  const [bulkMessage, setBulkMessage] = useState<string | null>(null);

  // Custom ConfirmModal & Toast state
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    confirmText: string;
    variant: "danger" | "warning" | "primary";
    action: () => Promise<void>;
  }>({
    isOpen: false,
    title: "",
    message: "",
    confirmText: "Confirm",
    variant: "danger",
    action: async () => {},
  });

  const [toast, setToast] = useState<{ type: "success" | "error" | "warning" | "info"; message: string } | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const requestDeleteStaffFromTable = (staffItem: any) => {
    setConfirmModal({
      isOpen: true,
      title: `Delete Staff Record #${staffItem.id}`,
      message: `Are you sure you want to PERMANENTLY delete ${staffItem.full_name} (${staffItem.staff_code || `EMP-${staffItem.id}`})? All associated contract history will be removed.`,
      confirmText: "Delete Staff Record",
      variant: "danger",
      action: async () => {
        setDeleteLoading(true);
        try {
          const res = await fetch(`/api/staff/${staffItem.id}`, { method: "DELETE" });
          const json = await res.json();
          if (!res.ok || !json.success) throw new Error(json.error || "Failed to delete staff record");
          setToast({ type: "success", message: `Staff record #${staffItem.id} (${staffItem.full_name}) deleted successfully.` });
          fetchStaff();
        } catch (err: any) {
          setToast({ type: "error", message: err.message || "Failed to delete record." });
        } finally {
          setDeleteLoading(false);
          setConfirmModal((prev) => ({ ...prev, isOpen: false }));
        }
      },
    });
  };

  const fetchStaff = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/staff?year=${encodeURIComponent(activeYear)}`);
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to load staff list");
      }
      setStaffList(json.data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStaff();
  }, [activeYear]);

  useEffect(() => {
    fetch("/api/admin/cms/stations")
      .then((r) => r.json())
      .then((d) => {
        if (d?.success && Array.isArray(d.stations)) {
          setStationHierarchy(d.stations);
        }
      })
      .catch(() => {});
    fetch("/api/auth/check")
      .then((r) => r.json())
      .then((d) => {
        if (d?.user) {
          setCurrentUserName(d.user.name || d.user.username || "Admin");
          setCurrentUserRole(d.user.role || "HR Officer");
        }
      })
      .catch(() => {});

    if (typeof window !== "undefined") {
      const handleUrlParams = () => {
        const params = new URLSearchParams(window.location.search);
        if (params.get("add") === "true" || params.get("openAdd") === "true") {
          setShowAddStaffModal(true);
        }
      };
      handleUrlParams();
      window.addEventListener("popstate", handleUrlParams);
      const interval = setInterval(handleUrlParams, 350);
      return () => {
        window.removeEventListener("popstate", handleUrlParams);
        clearInterval(interval);
      };
    }
  }, []);

  const handleApproveStaff = async (staffId: number) => {
    try {
      const res = await fetch(`/api/staff/${staffId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_name: currentUserName, user_role: currentUserRole }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to approve staff member.");
      setToast({ type: "success", message: json.message || "Staff member approved successfully." });
      setViewStaffTarget(null);
      fetchStaff();
    } catch (err: any) {
      setToast({ type: "error", message: err.message || "Approval failed." });
    }
  };

  const handleRejectStaff = async (staffId: number, reason: string) => {
    try {
      const res = await fetch(`/api/staff/${staffId}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_name: currentUserName,
          user_role: currentUserRole,
          rejection_reason: reason,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to reject staff member.");
      setToast({ type: "warning", message: json.message || "Staff submission rejected." });
      setViewStaffTarget(null);
      fetchStaff();
    } catch (err: any) {
      setToast({ type: "error", message: err.message || "Rejection failed." });
    }
  };

  // Unique canonical stations for filter dropdown (includes parent stations that have child PVTS)
  const departments = useMemo(() => {
    const set = new Set<string>();
    const parentByChild = new Map<string, string>();
    for (const st of stationHierarchy) {
      if (st.parent_station) {
        parentByChild.set(normalizeStation(st.name), normalizeStation(st.parent_station));
      }
    }
    staffList.forEach((s) => {
      const station = s.canonicalStation || s.department;
      if (station) {
        set.add(station);
        const parent = parentByChild.get(normalizeStation(station));
        if (parent) set.add(parent);
      }
    });
    return Array.from(set).sort();
  }, [staffList, stationHierarchy]);

  // Duplicate employee detection logic
  const duplicateStaffIds = useMemo(() => {
    const set = new Set<number>();
    const seenCodes = new Map<string, number>();
    const seenSsnit = new Map<string, number>();
    const seenNia = new Map<string, number>();

    staffList.forEach((s) => {
      if (s.staff_code) {
        const code = s.staff_code.trim().toLowerCase();
        if (code && code !== "n/a" && code !== "none") {
          if (seenCodes.has(code)) {
            set.add(s.id);
            set.add(seenCodes.get(code)!);
          } else {
            seenCodes.set(code, s.id);
          }
        }
      }

      if (s.ssnit_no) {
        const ssnit = s.ssnit_no.trim().toLowerCase();
        if (ssnit && ssnit !== "n/a" && ssnit !== "none" && ssnit !== "-") {
          if (seenSsnit.has(ssnit)) {
            set.add(s.id);
            set.add(seenSsnit.get(ssnit)!);
          } else {
            seenSsnit.set(ssnit, s.id);
          }
        }
      }

      if (s.nia_number) {
        const nia = s.nia_number.trim().toLowerCase();
        if (nia && nia !== "n/a" && nia !== "none" && nia !== "-" && nia !== "gha-") {
          if (seenNia.has(nia)) {
            set.add(s.id);
            set.add(seenNia.get(nia)!);
          } else {
            seenNia.set(nia, s.id);
          }
        }
      }
    });

    return set;
  }, [staffList]);

  // Duplicate bank account detection logic
  const duplicateBankStaffIds = useMemo(() => {
    const set = new Set<number>();
    const seenBanks = new Map<string, number>();

    staffList.forEach((s) => {
      if (s.bank_account) {
        const acct = String(s.bank_account).trim().toLowerCase();
        if (acct && !["n/a", "na", "none", "-", "0", "0000"].includes(acct)) {
          if (seenBanks.has(acct)) {
            set.add(s.id);
            set.add(seenBanks.get(acct)!);
          } else {
            seenBanks.set(acct, s.id);
          }
        }
      }
    });

    return set;
  }, [staffList]);

  const roleUpper = (currentUserRole || "").toUpperCase();
  // Pending submissions tab is visible to HR Officers, Validation Officers, Approval Officers, and Admins
  const canSeePendingApprovals = true;
  const canApproveSubmissions =
    roleUpper.includes("APPROVAL") ||
    roleUpper.includes("MANAGER") ||
    roleUpper.includes("DIRECTOR") ||
    roleUpper.includes("ADMIN") ||
    roleUpper.includes("SUPER") ||
    roleUpper.includes("VALIDAT");

  // Only Validation Officers, HR Managers, Directors, Inspectors & Administrators can see/use validate button
  const canValidateStaff =
    roleUpper.includes("VALIDAT") ||
    roleUpper.includes("MANAGER") ||
    roleUpper.includes("DIRECTOR") ||
    roleUpper.includes("INSPECTOR") ||
    roleUpper.includes("ADMIN") ||
    roleUpper.includes("SUPER");

  const isValidatedForMonth = (staffItem: any, month: string) => {
    if (!staffItem.validations) return false;
    return staffItem.validations.some((v: any) => v.month.toLowerCase() === month.toLowerCase());
  };

  // Filtered & Sorted staff
  const processedStaff = useMemo(() => {
    return staffList
      .filter((item) => {
        // Approval / Status filter
        if (statusFilter === "pending") {
          if (item.approval_status !== "PENDING_APPROVAL") return false;
        } else if (statusFilter === "rejected") {
          if (item.approval_status !== "REJECTED") return false;
        } else if (statusFilter === "all") {
          // Exclude Terminated staff and unapproved pending staff from Active Staff Directory
          if (item.computedStatus?.toLowerCase() === "terminated") {
            return false;
          }
          if (item.approval_status === "PENDING_APPROVAL") {
            return false;
          }
        } else if (statusFilter === "terminated") {
          if (item.computedStatus?.toLowerCase() !== "terminated") {
            return false;
          }
        } else if (statusFilter === "duplicates") {
          if (!duplicateStaffIds.has(item.id)) {
            return false;
          }
        } else if (statusFilter === "duplicate_banks") {
          if (!duplicateBankStaffIds.has(item.id)) {
            return false;
          }
        } else {
          if (item.computedStatus?.toLowerCase() !== statusFilter.toLowerCase()) {
            return false;
          }
        }
        // Department / canonical station filter (includes child PVTS under a parent station)
        if (departmentFilter !== "all") {
          const allowed = expandStationFilter(departmentFilter, stationHierarchy);
          const itemStation = normalizeStation(item.canonicalStation || item.department);
          if (!allowed.has(itemStation)) {
            return false;
          }
        }
        // Search filter
        if (search.trim()) {
          const q = search.toLowerCase();
          const matchName = item.full_name?.toLowerCase().includes(q);
          const matchCode = item.staff_code?.toLowerCase().includes(q);
          const matchRole = item.role?.toLowerCase().includes(q);
          const matchDept = item.department?.toLowerCase().includes(q);
          const matchSsnit = item.ssnit_no?.toLowerCase().includes(q);
          const matchNia = item.nia_number?.toLowerCase().includes(q);
          const matchGender = item.gender?.toLowerCase().includes(q);
          const matchEmail = item.email?.toLowerCase().includes(q);
          if (!matchName && !matchCode && !matchRole && !matchDept && !matchSsnit && !matchNia && !matchGender && !matchEmail) return false;
        }
        return true;
      })
      .sort((a, b) => {
        // When viewing Duplicate Bank Accounts, group matching account pairs side-by-side
        if (statusFilter === "duplicate_banks") {
          const acctA = String(a.bank_account || "").trim().toLowerCase();
          const acctB = String(b.bank_account || "").trim().toLowerCase();
          if (acctA !== acctB) return acctA.localeCompare(acctB);
          return (a.full_name || "").localeCompare(b.full_name || "");
        }

        let valA: any = "";
        let valB: any = "";

        if (sortBy === "name") {
          valA = a.full_name || "";
          valB = b.full_name || "";
        } else if (sortBy === "id") {
          valA = parseInt(String(a.staff_code || a.id).replace(/\D/g, ""), 10) || a.id || 0;
          valB = parseInt(String(b.staff_code || b.id).replace(/\D/g, ""), 10) || b.id || 0;
        } else if (sortBy === "endDate") {
          const fallback = sortOrder === "desc" ? 0 : 9999999999999;
          valA = a.currentContract?.end_date ? new Date(a.currentContract.end_date).getTime() : fallback;
          valB = b.currentContract?.end_date ? new Date(b.currentContract.end_date).getTime() : fallback;
        } else if (sortBy === "days") {
          const fallback = sortOrder === "desc" ? -9999 : 9999;
          valA = a.daysRemaining !== null && a.daysRemaining !== undefined ? a.daysRemaining : fallback;
          valB = b.daysRemaining !== null && b.daysRemaining !== undefined ? b.daysRemaining : fallback;
        }

        if (valA < valB) return sortOrder === "asc" ? -1 : 1;
        if (valA > valB) return sortOrder === "asc" ? 1 : -1;

        // Tie-breaker: Highest Staff Code / ID comes FIRST (e.g. TEMP-10425 above TEMP-10420)
        const codeNumA = parseInt(String(a.staff_code || a.id).replace(/\D/g, ""), 10) || a.id || 0;
        const codeNumB = parseInt(String(b.staff_code || b.id).replace(/\D/g, ""), 10) || b.id || 0;
        return codeNumB - codeNumA;
      });
  }, [staffList, search, statusFilter, departmentFilter, sortBy, sortOrder, stationHierarchy, duplicateStaffIds, duplicateBankStaffIds]);

  // Pagination State (25 items per page)
  const PAGE_SIZE = 25;
  const [currentPage, setCurrentPage] = useState(1);

  // Reset pagination to page 1 whenever search or filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusFilter, departmentFilter, sortBy, sortOrder]);

  const totalPages = Math.max(1, Math.ceil(processedStaff.length / PAGE_SIZE));

  const paginatedStaff = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return processedStaff.slice(start, start + PAGE_SIZE);
  }, [processedStaff, currentPage]);

  const toggleSelectStaff = (id: number) => {
    setSelectedStaffIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAllPage = (pageStaff: any[]) => {
    const pageIds = pageStaff.map((s) => s.id);
    const allSelected = pageIds.every((id) => selectedStaffIds.includes(id));
    if (allSelected) {
      setSelectedStaffIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedStaffIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const handleBulkRenew = async () => {
    if (selectedStaffIds.length === 0) return;
    setBulkRenewing(true);
    setBulkMessage(null);
    try {
      const res = await fetch("/api/staff/bulk-renew", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ staffIds: selectedStaffIds }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Bulk renewal failed");
      }
      setBulkMessage(json.message);
      setSelectedStaffIds([]);
      await fetchStaff();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBulkRenewing(false);
    }
  };

  const toggleSort = (field: "name" | "endDate" | "days" | "id") => {
    if (sortBy === field) {
      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
    } else {
      setSortBy(field);
      setSortOrder(field === "name" ? "asc" : "desc");
    }
  };

  return (
    <SidebarLayout>
      <div className="space-y-6">
        {/* Header & Main Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <div>
            <h1 className="text-2xl font-black tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
              Temporary Staff Directory
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
              Manage rolling 6-month contracts, renewals, and terminations
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setShowSubmissionsModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 hover:bg-amber-100 text-xs font-bold border border-amber-300 dark:border-amber-800 transition self-start sm:self-auto shadow-xs"
            >
              <Clock className="h-4 w-4 text-amber-600 animate-pulse" />
              <span>Track My Submissions</span>
            </button>
            <a
              href="/api/export?filter=expiring&export_type=expiring"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white text-xs font-bold shadow-md shadow-amber-600/20 transition self-start sm:self-auto"
            >
              <Download className="h-4 w-4" />
              <span>Export Expiring Staff (.xlsx)</span>
            </a>
            <button
              onClick={() => setShowAddStaffModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md shadow-emerald-600/20 transition self-start sm:self-auto"
            >
              <UserPlus className="h-4 w-4" />
              <span>Add New Staff</span>
            </button>
          </div>
        </div>

        {/* Filter & Search Toolbar */}
        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
          {/* Tab Switcher: Active Staff vs Pending Approvals vs Duplicate Staff vs Archived Staff */}
          <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3 flex-wrap">
            <button
              onClick={() => setStatusFilter("all")}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
                statusFilter === "all"
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>Active Staff Directory</span>
            </button>

            {canSeePendingApprovals && (
              <button
                onClick={() => setStatusFilter("pending")}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
                  statusFilter === "pending"
                    ? "bg-amber-600 text-white shadow-xs"
                    : "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 hover:bg-amber-100 border border-amber-200 dark:border-amber-800"
                }`}
              >
                <Clock className="h-3.5 w-3.5 text-amber-500 animate-pulse" />
                <span>
                  {canApproveSubmissions ? "Pending Officer Approvals" : "Pending Submissions"} (
                  {staffList.filter((s) => s.approval_status === "PENDING_APPROVAL").length})
                </span>
              </button>
            )}

            <button
              onClick={() => setStatusFilter("duplicates")}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
                statusFilter === "duplicates"
                  ? "bg-amber-600 text-white shadow-xs"
                  : "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 hover:bg-amber-100 border border-amber-200 dark:border-amber-800"
              }`}
            >
              <AlertCircle className="h-3.5 w-3.5 text-amber-500" />
              <span>Duplicate Records ({duplicateStaffIds.size})</span>
            </button>

            <button
              onClick={() => setStatusFilter("terminated")}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
                statusFilter === "terminated"
                  ? "bg-rose-600 text-white shadow-xs"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <Archive className="h-3.5 w-3.5" />
              <span>Archived Staff List (Terminated)</span>
            </button>

            <button
              onClick={() => setStatusFilter("duplicate_banks")}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
                statusFilter === "duplicate_banks"
                  ? "bg-rose-600 text-white shadow-xs"
                  : "bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 hover:bg-rose-100 border border-rose-200 dark:border-rose-800"
              }`}
            >
              <CreditCard className="h-3.5 w-3.5" />
              <span>Duplicate Bank Accounts ({duplicateBankStaffIds.size})</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Search Box */}
            <div className="relative">
              <input
                type="text"
                placeholder="Search name, code, role, dept..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9 pr-4 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 focus:outline-none"
              />
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
            </div>

            {/* Status Filter (Shadcn UI Select) */}
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger>
                <SelectValue placeholder="All Contract Statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Active Staff Directory (Excludes Terminated)</SelectItem>
                {canSeePendingApprovals && (
                  <>
                    <SelectItem value="pending" className="font-bold text-amber-600 dark:text-amber-400">
                      Pending Officer Approval Queue ({staffList.filter(s => s.approval_status === "PENDING_APPROVAL").length})
                    </SelectItem>
                    <SelectItem value="rejected" className="font-bold text-rose-600 dark:text-rose-400">
                      Rejected Submissions ({staffList.filter(s => s.approval_status === "REJECTED").length})
                    </SelectItem>
                  </>
                )}
                <SelectItem value="duplicates">
                  Duplicate Records List ({duplicateStaffIds.size})
                </SelectItem>
                <SelectItem value="duplicate_banks" className="font-bold text-rose-600 dark:text-rose-400">
                  Duplicate Bank Accounts ({duplicateBankStaffIds.size})
                </SelectItem>
                <SelectItem value="active">Active Only</SelectItem>
                <SelectItem value="expiring soon">Expiring Soon (≤30d)</SelectItem>
                <SelectItem value="expired">Expired Only</SelectItem>
                <SelectItem value="terminated">Archived Staff List (Terminated)</SelectItem>
              </SelectContent>
            </Select>

            {/* Station Filter (Shadcn UI Select) */}
            <Select value={departmentFilter} onValueChange={setDepartmentFilter}>
              <SelectTrigger>
                <SelectValue placeholder="All Stations" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Stations</SelectItem>
                {departments.map((dept) => (
                  <SelectItem key={dept} value={dept}>
                    {dept}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* Sort Dropdown */}
            <div className="flex items-center gap-2">
              <button
                onClick={() => toggleSort("days")}
                className={`flex-1 px-3 py-2 text-xs font-semibold rounded-xl border transition flex items-center justify-center gap-1.5 ${
                  sortBy === "days"
                    ? sortOrder === "desc"
                      ? "bg-emerald-50 border-emerald-300 text-emerald-700 dark:bg-emerald-950/60 dark:border-emerald-800 dark:text-emerald-300"
                      : "bg-rose-50 border-rose-300 text-rose-700 dark:bg-rose-950/60 dark:border-rose-800 dark:text-rose-300"
                    : "border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                <ArrowUpDown className="h-3.5 w-3.5" />
                <span>Sort Expiration ({sortOrder.toUpperCase()})</span>
              </button>
            </div>
          </div>

          {/* Bulk Action Bar & Feedback */}
          {bulkMessage && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center gap-2">
              <UserCheck className="h-4 w-4 shrink-0" />
              <span>{bulkMessage}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-center justify-between text-xs text-slate-500 dark:text-slate-400 px-1 pt-1 gap-2">
            <span>
              Showing <strong>{processedStaff.length}</strong> of {staffList.length} staff records
              {selectedStaffIds.length > 0 && (
                <span className="ml-2 px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950 text-emerald-600 font-bold">
                  ({selectedStaffIds.length} Selected)
                </span>
              )}
            </span>

            <div className="flex items-center gap-2">
              {selectedStaffIds.length > 0 && (
                <button
                  onClick={handleBulkRenew}
                  disabled={bulkRenewing}
                  className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs transition disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${bulkRenewing ? "animate-spin" : ""}`} />
                  <span>{bulkRenewing ? "Renewing..." : `Bulk Renew Selected (${selectedStaffIds.length})`}</span>
                </button>
              )}

              {(search || statusFilter !== "all" || departmentFilter !== "all") && (
                <button
                  onClick={() => {
                    setSearch("");
                    setStatusFilter("all");
                    setDepartmentFilter("all");
                    setSelectedStaffIds([]);
                  }}
                  className="text-emerald-600 dark:text-emerald-400 hover:underline font-semibold"
                >
                  Reset Filters
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Master Staff Table */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/80 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  <th className="p-3.5 w-10 text-center">
                    <input
                      type="checkbox"
                      checked={
                        paginatedStaff.length > 0 &&
                        paginatedStaff.every((s) => selectedStaffIds.includes(s.id))
                      }
                      onChange={() => toggleSelectAllPage(paginatedStaff)}
                      className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 h-4 w-4"
                    />
                  </th>
                  <th className="px-4 py-3.5 cursor-pointer" onClick={() => toggleSort("name")}>
                    <div className="flex items-center gap-1">
                      <span>Staff Member</span>
                      <ArrowUpDown className="h-3 w-3" />
                    </div>
                  </th>
                  <th className="px-4 py-3.5">Station / Role</th>
                  <th className="px-4 py-3.5">Contract Period</th>
                  <th className="px-4 py-3.5 cursor-pointer" onClick={() => toggleSort("days")}>
                    <div className="flex items-center gap-1">
                      <span>Days Remaining</span>
                      <ArrowUpDown className="h-3 w-3" />
                    </div>
                  </th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5 text-center">Renewal #</th>
                  <th className="px-4 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-12 text-center text-slate-400">
                      Loading staff database records...
                    </td>
                  </tr>
                ) : processedStaff.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-12 text-center text-slate-500 dark:text-slate-400">
                      No matching staff records found. Try adjusting your filters.
                    </td>
                  </tr>
                ) : (
                  paginatedStaff.map((staff) => {
                    const currentContract = staff.currentContract;
                    const status = staff.computedStatus;
                    const days = staff.daysRemaining;

                    return (
                      <tr
                        key={staff.id}
                        className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition ${
                          selectedStaffIds.includes(staff.id) ? "bg-emerald-50/40 dark:bg-emerald-950/20" : ""
                        }`}
                      >
                        {/* Checkbox Selection */}
                        <td className="p-3.5 text-center">
                          <input
                            type="checkbox"
                            checked={selectedStaffIds.includes(staff.id)}
                            onChange={() => toggleSelectStaff(staff.id)}
                            className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 h-4 w-4"
                          />
                        </td>

                        {/* Name & Code */}
                        <td className="px-4 py-3.5">
                          <div>
                            <Link
                              href={`/staff/${staff.id}`}
                              className="font-bold text-slate-900 dark:text-white hover:text-emerald-600 dark:hover:text-emerald-400 transition"
                            >
                              {staff.full_name}
                            </Link>
                            <div className="font-mono text-[11px] text-slate-400 mt-1 flex items-center gap-1.5 flex-wrap">
                              <span className="font-semibold text-slate-500">{staff.staff_code || `EMP-${staff.id}`}</span>
                              {staff.approval_status === "PENDING_APPROVAL" && (
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 flex items-center gap-1">
                                  <Clock className="h-3 w-3 animate-pulse text-amber-600" />
                                  Pending HR Approval
                                </span>
                              )}
                              {staff.approval_status === "REJECTED" && (
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-800 flex items-center gap-1">
                                  <XCircle className="h-3 w-3 text-rose-600" />
                                  Rejected Submission
                                </span>
                              )}
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                  staff.ssnit_no
                                    ? "bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                                    : "bg-slate-100 dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700"
                                }`}
                              >
                                SSNIT: {staff.ssnit_no || "N/A"}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                  staff.nia_number
                                    ? "bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                                    : "bg-slate-100 dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700"
                                }`}
                              >
                                NIA: {staff.nia_number || "N/A"}
                              </span>
                              {staff.validations && staff.validations.length > 0 && (
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                    staff.validations[0].month.includes("(Supplementary)")
                                      ? "bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800"
                                      : "bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                                  }`}
                                >
                                  ✓ {staff.validations[0].month}
                                </span>
                              )}
                              {duplicateStaffIds.has(staff.id) && (
                                <button
                                  onClick={() => setMergeTarget(staff)}
                                  title="Click to Compare, Merge or Delete Duplicate Record"
                                  className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-300 font-bold border border-amber-200 dark:border-amber-800 text-[10px] flex items-center gap-1 hover:bg-amber-100 transition animate-pulse"
                                >
                                  <AlertCircle className="h-3 w-3 text-amber-500" />
                                  <span>Duplicate Record (Click to Merge/Delete)</span>
                                </button>
                              )}
                              {duplicateBankStaffIds.has(staff.id) && (
                                <button
                                  onClick={() => setEditStaffTarget(staff)}
                                  title="Shared bank account detected — click to edit bank details"
                                  className="px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300 font-bold border border-rose-200 dark:border-rose-800 text-[10px] flex items-center gap-1 hover:bg-rose-100 transition"
                                >
                                  <CreditCard className="h-3 w-3 text-rose-500" />
                                  <span>Duplicate Bank Account (Click to Fix)</span>
                                </button>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Dept & Role */}
                        <td className="px-4 py-3.5">
                          <div className="font-semibold text-slate-800 dark:text-slate-200">
                            {staff.department || "Unassigned"}
                          </div>
                          <div className="text-slate-500 text-[11px]">{staff.role || "Staff"}</div>
                        </td>

                        {/* Contract Dates */}
                        <td className="px-4 py-3.5">
                          {currentContract ? (
                            <div>
                              <div className="font-medium text-slate-800 dark:text-slate-200">
                                {formatDateReadable(currentContract.start_date)}
                              </div>
                              <div className="text-slate-500 text-[11px]">
                                to {formatDateReadable(currentContract.end_date)}
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-400 italic">No contract</span>
                          )}
                        </td>

                        {/* Days Remaining */}
                        <td className="px-4 py-3.5 font-medium">
                          {currentContract && !currentContract.is_terminated ? (
                            days !== null && days <= 30 ? (
                              <span className="font-bold text-amber-600 dark:text-amber-400">
                                {days <= 0 ? `0 days (${Math.abs(days)}d past)` : `${days} days`}
                              </span>
                            ) : (
                              <span className="text-slate-700 dark:text-slate-300">{days} days</span>
                            )
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        {/* Status Badge */}
                        <td className="px-4 py-3.5">
                          <div className="flex flex-col gap-1 items-start">
                            <StatusBadge status={status} daysRemaining={days} size="sm" />
                            {staff.approval_status === "PENDING_EDIT_APPROVAL" && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200 border border-amber-300 dark:border-amber-800 flex items-center gap-1 animate-pulse">
                                <Clock className="h-3 w-3 text-amber-600" />
                                <span>Pending Edit Approval</span>
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Renewal # */}
                        <td className="px-4 py-3.5 text-center font-mono font-semibold text-slate-700 dark:text-slate-300">
                          {currentContract ? `#${currentContract.renewal_number}` : "-"}
                        </td>

                        {/* Actions */}
                        <td className="px-4 py-3.5 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {/* Approve / Reject Actions for Pending Staff */}
                            {staff.approval_status === "PENDING_APPROVAL" && (
                              canApproveSubmissions ? (
                                <button
                                  onClick={() => handleApproveStaff(staff.id)}
                                  title="Approve Temporary Staff Member"
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white text-xs font-bold shadow-xs transition"
                                >
                                  <ShieldCheckIcon className="h-3.5 w-3.5" />
                                  <span>Approve</span>
                                </button>
                              ) : (
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold text-amber-700 bg-amber-50 dark:bg-amber-950 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                  Awaiting Approval
                                </span>
                              )
                            )}

                            {/* Merge Duplicate Button */}
                            {duplicateStaffIds.has(staff.id) && (
                              <button
                                onClick={() => setMergeTarget(staff)}
                                title="Compare, Merge or Delete Duplicate Record"
                                className="p-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300 font-bold hover:bg-amber-100 transition"
                              >
                                <GitMerge className="h-4 w-4" />
                              </button>
                            )}

                            {/* Validate Button (Tick Icon - Restricted to Validation Officer, HR Manager, Director, Inspector, Admin) */}
                            {canValidateStaff && (
                              <button
                                onClick={() => setValidateTarget(staff)}
                                disabled={status === "Expired" || status === "Terminated"}
                                title={
                                  status === "Expired" || status === "Terminated"
                                    ? `Validation Disabled (${status} Staff)`
                                    : "Click to Validate Staff for Monthly Payment"
                                }
                                className={`p-1.5 rounded-lg transition ${
                                  status === "Expired" || status === "Terminated"
                                    ? "text-slate-300 dark:text-slate-700 cursor-not-allowed opacity-40"
                                    : "text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                                }`}
                              >
                                <CheckCircle2 className="h-4 w-4" />
                              </button>
                            )}

                            <button
                              onClick={() => setViewStaffTarget(staff)}
                              title="View Details, Bio & Per-Staff Activity Log"
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 dark:hover:text-white transition"
                            >
                              <Eye className="h-4 w-4" />
                            </button>

                            {/* Edit Employee Data (Pencil Icon) */}
                            <button
                              onClick={() => setEditStaffTarget(staff)}
                              title="Edit Employee Data (Personal, SSNIT, Bank & Contract)"
                              className="p-1.5 rounded-lg text-amber-600 hover:text-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/60 dark:text-amber-400 transition"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>

                            {/* Renew Button (Active or Expiring) */}
                            {currentContract && !currentContract.is_terminated && (
                              <button
                                onClick={() => setRenewTarget(staff)}
                                title="Renew Contract (+6 Months)"
                                className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 dark:text-emerald-400 transition"
                              >
                                <RefreshCw className="h-4 w-4" />
                              </button>
                            )}

                            {/* Terminate Button */}
                            {currentContract && !currentContract.is_terminated && (
                              <button
                                onClick={() => setTerminateTarget(staff)}
                                title="Terminate Early"
                                className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/60 transition"
                              >
                                <UserX className="h-4 w-4" />
                              </button>
                            )}

                            {/* Reinstate Button (Terminated / Archived Staff) */}
                            {(status === "Terminated" || (currentContract && currentContract.is_terminated)) && (
                              <button
                                onClick={() => setReinstateTarget(staff)}
                                title="Reinstate Staff Member"
                                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white text-xs font-bold shadow-xs transition ml-1"
                              >
                                <UserCheck className="h-3.5 w-3.5" />
                                <span>Reinstate</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* 25-Item Pagination Controls Footer Bar */}
          {processedStaff.length > 0 && (
            <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs bg-slate-50/50 dark:bg-slate-950/40">
              <div className="text-slate-500 dark:text-slate-400 font-medium">
                Showing <strong>{Math.min((currentPage - 1) * PAGE_SIZE + 1, processedStaff.length)}</strong> to{" "}
                <strong>{Math.min(currentPage * PAGE_SIZE, processedStaff.length)}</strong> of{" "}
                <strong>{processedStaff.length}</strong> staff members
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage(1)}
                  title="First Page"
                  className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition"
                >
                  <ChevronsLeft className="h-4 w-4" />
                </button>

                <button
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  title="Previous Page"
                  className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>

                <span className="px-3 py-1 font-bold text-slate-800 dark:text-slate-200">
                  Page {currentPage} of {totalPages}
                </span>

                <button
                  disabled={currentPage === totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  title="Next Page"
                  className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>

                <button
                  disabled={currentPage === totalPages}
                  onClick={() => setCurrentPage(totalPages)}
                  title="Last Page"
                  className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition"
                >
                  <ChevronsRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Renew Modal */}
      <RenewModal
        isOpen={!!renewTarget}
        onClose={() => setRenewTarget(null)}
        staff={renewTarget}
        onSuccess={(result: any) => {
          fetchStaff();
          if (result?.isPendingApproval) {
            setToast({ type: "info", message: result.message || "Contract renewal request submitted to Approval Officer for review." });
          } else {
            setToast({ type: "success", message: "Contract renewed successfully." });
          }
        }}
      />

      {/* Terminate Modal */}
      <TerminateModal
        isOpen={!!terminateTarget}
        onClose={() => setTerminateTarget(null)}
        staff={terminateTarget}
        onSuccess={(result: any) => {
          fetchStaff();
          if (result?.isPendingApproval) {
            setToast({ type: "info", message: result.message || "Contract termination request submitted to Approval Officer for review." });
          } else {
            setToast({ type: "success", message: "Contract terminated successfully." });
          }
        }}
      />

      {/* Reinstate Modal */}
      <ReinstateModal
        isOpen={!!reinstateTarget}
        onClose={() => setReinstateTarget(null)}
        staff={reinstateTarget}
        onSuccess={fetchStaff}
      />

      {/* Modals */}
      <AddStaffModal
        isOpen={showAddStaffModal}
        onClose={() => {
          setShowAddStaffModal(false);
          if (typeof window !== "undefined") {
            const url = new URL(window.location.href);
            if (url.searchParams.has("add") || url.searchParams.has("openAdd")) {
              url.searchParams.delete("add");
              url.searchParams.delete("openAdd");
              window.history.replaceState({}, "", url.pathname + (url.search || ""));
            }
          }
        }}
        onSuccess={(newStaff) => {
          fetchStaff();
          if (newStaff?.approval_status === "PENDING_APPROVAL") {
            setToast({
              type: "info",
              message: `Staff record for ${newStaff.full_name || "new staff"} submitted successfully. Awaiting Approval Officer review.`,
            });
            setStatusFilter("pending");
          } else {
            setToast({
              type: "success",
              message: `Staff member ${newStaff?.full_name ? `(${newStaff.full_name})` : ""} added successfully.`,
            });
          }
        }}
      />

      <ValidateStaffModal
        isOpen={!!validateTarget}
        staff={validateTarget}
        onClose={() => setValidateTarget(null)}
        onSuccess={() => fetchStaff()}
      />

      <ViewStaffDetailModal
        isOpen={!!viewStaffTarget}
        staff={viewStaffTarget}
        onClose={() => setViewStaffTarget(null)}
        currentUserRole={currentUserRole}
        currentUserName={currentUserName}
        onApprove={() => viewStaffTarget && handleApproveStaff(viewStaffTarget.id)}
        onReject={(reason) => viewStaffTarget && handleRejectStaff(viewStaffTarget.id, reason)}
        onEdit={(staff) => setEditStaffTarget(staff)}
      />

      <EditStaffModal
        isOpen={!!editStaffTarget}
        staff={editStaffTarget}
        onClose={() => setEditStaffTarget(null)}
        onSuccess={(result) => {
          fetchStaff();
          if (result?.isPendingApproval) {
            setToast({ type: "info", message: result.message || "Edit request submitted to Approval Officer for review." });
          } else {
            setToast({ type: "success", message: "Employee data updated successfully." });
          }
        }}
      />

      <MergeDuplicateModal
        isOpen={!!mergeTarget}
        staff={mergeTarget}
        allStaff={staffList}
        onClose={() => setMergeTarget(null)}
        onSuccess={() => fetchStaff()}
      />

      <MySubmissionsModal
        isOpen={showSubmissionsModal}
        onClose={() => setShowSubmissionsModal(false)}
        currentUserName={currentUserName}
        onViewStaffDetail={(item) => setViewStaffTarget(item)}
      />

      <ConfirmModal
        isOpen={confirmModal.isOpen}
        onClose={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
        onConfirm={confirmModal.action}
        title={confirmModal.title}
        message={confirmModal.message}
        confirmText={confirmModal.confirmText}
        variant={confirmModal.variant}
        loading={deleteLoading}
      />

      {toast && (
        <Toast
          type={toast.type}
          message={toast.message}
          onClose={() => setToast(null)}
        />
      )}
    </SidebarLayout>
  );
}
