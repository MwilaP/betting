import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, KeyRound, Loader2, LogOut, Moon, Save, Sun, Trash2, User } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { apiFetch } from "../lib/api.js";
import { isSupabaseEnabled, supabase } from "../lib/supabase.js";
import { ConfirmDialog } from "../components/UI.jsx";

export default function ProfilePage() {
  const { user, setUser, theme, toggleTheme, updateProfile, logout, pushToast } = useAuth();
  const navigate = useNavigate();

  const [profileForm, setProfileForm] = useState({
    fullName: user?.fullName || "",
    email: user?.email || "",
    phone: user?.phone || "",
    oddsFormat: user?.oddsFormat || "decimal",
    notificationsEnabled: Boolean(user?.notificationsEnabled),
  });
  const [savingProfile, setSavingProfile] = useState(false);

  const [pwForm, setPwForm] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [savingPw, setSavingPw] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirmWord, setDeleteConfirmWord] = useState("");
  const [deleting, setDeleting] = useState(false);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await updateProfile(profileForm);
      pushToast("Profile and preferences updated.");
    } catch (err) {
      pushToast(err.message || "Could not update profile.", "error");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (pwForm.newPassword.length < 8) {
      return pushToast("New password must be at least 8 characters.", "error");
    }
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      return pushToast("New passwords do not match.", "error");
    }
    setSavingPw(true);
    try {
      if (isSupabaseEnabled && supabase) {
        const { error: sbErr } = await supabase.auth.updateUser({ password: pwForm.newPassword });
        if (sbErr) throw new Error(sbErr.message);
        pushToast("Password updated.");
      } else {
        const res = await apiFetch("/api/profile/change-password", {
          method: "POST",
          body: pwForm,
        });
        pushToast(res.message || "Password changed.");
      }
      setPwForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
    } catch (err) {
      pushToast(err.message || "Could not change password.", "error");
    } finally {
      setSavingPw(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (isSupabaseEnabled && deleteConfirmWord.trim().toUpperCase() !== "DELETE") {
      return pushToast('Please type "DELETE" to confirm account removal.', "error");
    }
    setDeleting(true);
    try {
      await apiFetch("/api/profile", {
        method: "DELETE",
        body: { password: deletePassword },
      });
      setUser(null);
      pushToast("Account permanently deleted.", "info");
      navigate("/", { replace: true });
    } catch (err) {
      pushToast(err.message || "Could not delete account.", "error");
    } finally {
      setDeleting(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  const inputCls =
    "h-11 w-full rounded-xl border border-[#D6DCE6] bg-[#F3F5F9] px-3.5 text-sm text-[#12141C] outline-none focus:border-[#374DF5] focus:bg-white dark:border-[#343A4F] dark:bg-[#242838] dark:text-white";

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="sofa-card flex items-center justify-between p-4">
        <div>
          <h1 className="text-base font-extrabold text-[#12141C] sm:text-lg dark:text-white">
            Profile &amp; Preferences
          </h1>
          <p className="text-xs text-[#7A8291] dark:text-[#9AA1AE]">
            Manage your account details, odds format, appearance, and security
          </p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#D6DCE6] px-3.5 text-xs font-bold text-[#12141C] hover:bg-[#F3F5F9] dark:border-[#343A4F] dark:text-slate-200 dark:hover:bg-[#242838]"
        >
          <LogOut className="h-3.5 w-3.5" /> Sign out
        </button>
      </div>

      {/* Profile & Preferences */}
      <form onSubmit={handleSaveProfile} className="sofa-card space-y-4 p-5">
        <div className="flex items-center gap-2 text-sm font-extrabold text-[#12141C] dark:text-white">
          <User className="h-4 w-4 text-[#374DF5]" /> Personal Info &amp; Odds Display
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <div>
            <label htmlFor="prof-name" className="mb-1 block text-xs font-bold text-[#5A6270] dark:text-[#9AA1AE]">
              Full name
            </label>
            <input
              id="prof-name"
              type="text"
              required
              value={profileForm.fullName}
              onChange={(e) => setProfileForm({ ...profileForm, fullName: e.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <label htmlFor="prof-email" className="mb-1 block text-xs font-bold text-[#5A6270] dark:text-[#9AA1AE]">
              Email
            </label>
            <input
              id="prof-email"
              type="email"
              required
              value={profileForm.email}
              onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <label htmlFor="prof-phone" className="mb-1 block text-xs font-bold text-[#5A6270] dark:text-[#9AA1AE]">
              Phone
            </label>
            <input
              id="prof-phone"
              type="tel"
              value={profileForm.phone}
              onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
              placeholder="+1 555 234 5678"
              className={inputCls}
            />
          </div>
          <div>
            <label htmlFor="prof-odds" className="mb-1 block text-xs font-bold text-[#5A6270] dark:text-[#9AA1AE]">
              Odds Format
            </label>
            <select
              id="prof-odds"
              value={profileForm.oddsFormat}
              onChange={(e) => setProfileForm({ ...profileForm, oddsFormat: e.target.value })}
              className={inputCls}
            >
              <option value="decimal">Decimal (1.65)</option>
              <option value="fractional">Fractional (13/20)</option>
              <option value="american">American (-154 / +120)</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#F3F5F9] p-3.5 dark:bg-[#242838]">
          <label className="flex cursor-pointer items-center gap-2.5 text-xs font-bold text-[#12141C] dark:text-white">
            <input
              type="checkbox"
              checked={profileForm.notificationsEnabled}
              onChange={(e) => setProfileForm({ ...profileForm, notificationsEnabled: e.target.checked })}
              className="h-4 w-4 rounded accent-[#374DF5]"
            />
            <Bell className="h-4 w-4 text-[#7A8291]" />
            Match &amp; VIP pick notifications
          </label>

          <button
            type="button"
            onClick={toggleTheme}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white px-3 text-xs font-bold text-[#12141C] ring-1 ring-[#DCE2EC] dark:bg-[#1B1E2B] dark:text-white dark:ring-[#343A4F]"
          >
            {theme === "dark" ? <Sun className="h-3.5 w-3.5 text-amber-400" /> : <Moon className="h-3.5 w-3.5 text-[#374DF5]" />}
            {theme === "dark" ? "Light Mode" : "Dark Mode"}
          </button>
        </div>

        <button
          type="submit"
          disabled={savingProfile}
          className="inline-flex h-10 items-center gap-2 rounded-full bg-[#374DF5] px-5 text-xs font-extrabold text-white hover:bg-[#2C3EC4] disabled:opacity-50"
        >
          {savingProfile ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Save changes
        </button>
      </form>

      {/* Change Password */}
      <form onSubmit={handleChangePassword} className="sofa-card space-y-4 p-5">
        <div className="flex items-center gap-2 text-sm font-extrabold text-[#12141C] dark:text-white">
          <KeyRound className="h-4 w-4 text-[#374DF5]" /> Change Password
        </div>
        <div className={`grid gap-3 ${isSupabaseEnabled ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}>
          {!isSupabaseEnabled && (
            <input
              type="password"
              required
              value={pwForm.currentPassword}
              onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
              placeholder="Current password"
              className={inputCls}
            />
          )}
          <input
            type="password"
            required
            value={pwForm.newPassword}
            onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
            placeholder="New password (8+ chars)"
            className={inputCls}
          />
          <input
            type="password"
            required
            value={pwForm.confirmPassword}
            onChange={(e) => setPwForm({ ...pwForm, confirmPassword: e.target.value })}
            placeholder="Confirm new password"
            className={inputCls}
          />
        </div>
        <button
          type="submit"
          disabled={savingPw}
          className="inline-flex h-10 items-center gap-2 rounded-full bg-[#12141C] px-5 text-xs font-extrabold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-white dark:text-[#12141C]"
        >
          {savingPw && <Loader2 className="h-4 w-4 animate-spin" />}
          Update password
        </button>
      </form>

      {/* Danger Zone */}
      <div className="sofa-card flex flex-wrap items-center justify-between gap-3 border border-[#D92D20]/25 p-5">
        <div>
          <div className="text-sm font-extrabold text-[#D92D20]">Delete Account</div>
          <p className="text-xs text-[#7A8291] dark:text-[#9AA1AE]">
            Permanently remove your profile, sessions, and all saved tickets.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDeleteOpen(true)}
          className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#D92D20] px-4 text-xs font-extrabold text-white hover:bg-red-700"
        >
          <Trash2 className="h-3.5 w-3.5" /> Delete Account
        </button>
      </div>

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => {
          setDeleteOpen(false);
          setDeletePassword("");
          setDeleteConfirmWord("");
        }}
        onConfirm={handleDeleteAccount}
        loading={deleting}
        destructive
        confirmLabel="Delete Permanently"
        title="Delete your account?"
        message={
          isSupabaseEnabled
            ? 'Type "DELETE" below to permanently remove your account and all saved tickets.'
            : "Enter your current password to permanently delete your account and all saved tickets."
        }
      >
        {isSupabaseEnabled ? (
          <input
            type="text"
            value={deleteConfirmWord}
            onChange={(e) => setDeleteConfirmWord(e.target.value)}
            placeholder='Type "DELETE" to confirm'
            className={inputCls}
          />
        ) : (
          <input
            type="password"
            value={deletePassword}
            onChange={(e) => setDeletePassword(e.target.value)}
            placeholder="Confirm current password"
            className={inputCls}
          />
        )}
      </ConfirmDialog>
    </div>
  );
}
