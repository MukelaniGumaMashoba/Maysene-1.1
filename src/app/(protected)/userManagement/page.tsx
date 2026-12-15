"use client";

import type React from "react";

import { useState, useEffect } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Settings, MapPin, Plus, Edit, Trash2, Key, Copy, Check, Download } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { sortUserActivityRows } from "@/lib/users/user-activity";
import {
  DriverFormFields,
  emptyDriverForm,
  type DriverFormValues,
} from "@/components/drivers/DriverFormFields";

interface User {
  id: string;
  email: string;
  role: string;
  company: string;
  created_at: string;
  last_sign_in_at: string | null;
  status: string;
}

interface Role {
  id: string;
  name: string;
  description: string;
  permissions: string[];
}

interface SystemSetting {
  id: string;
  category: string;
  name: string;
  value: string;
  description: string;
  type: "text" | "number" | "boolean" | "select";
  options?: string[];
}

export default function SettingsPage() {
  const supabase = createClient();
  const [users, setUsers] = useState<User[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [settings, setSettings] = useState<SystemSetting[]>([]);
  const [isAddUserOpen, setIsAddUserOpen] = useState(false);
  const [addUserRole, setAddUserRole] = useState<string>("");
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserPhone, setNewUserPhone] = useState("");
  const [driverCode, setDriverCode] = useState("");
  const [driverForm, setDriverForm] = useState<DriverFormValues>(emptyDriverForm);
  const [driverUploading, setDriverUploading] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState<{
    email: string;
    password: string;
    role: string;
  } | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [isEditRoleOpen, setIsEditRoleOpen] = useState(false);
  const [selectedRole, setSelectedRole] = useState<Role | null>(null);
  const [loading, setLoading] = useState(false);
  const [exportingUsers, setExportingUsers] = useState(false);

  useEffect(() => {
    fetchKlavaUsers();
    initializeRoles();
    initializeSettings();
  }, []);

  const fetchKlavaUsers = async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/users");
      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error);
      }

      setUsers(sortUserActivityRows((result.users || []) as User[]));
    } catch (error) {
      toast.error("Failed to fetch users");
    } finally {
      setLoading(false);
    }
  };

  const handleExportUsers = async () => {
    if (exportingUsers) return;
    setExportingUsers(true);
    try {
      const response = await fetch("/api/users/export", { cache: "no-store" });

      if (!response.ok) {
        const json = await response.json().catch(() => ({}));
        throw new Error(
          (json as { error?: string })?.error ||
            `Export failed (${response.status})`
        );
      }

      const blob = await response.blob();
      const disposition = response.headers.get("content-disposition") || "";
      const match = disposition.match(/filename="?([^"]+)"?/i);
      const filename =
        match?.[1] || `maysene-users-${new Date().toISOString().slice(0, 10)}.xlsx`;

      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
      toast.success("User activity exported");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to export users"
      );
    } finally {
      setExportingUsers(false);
    }
  };

  const initializeRoles = () => {
    setRoles([
      {
        id: "1",
        name: "Administrator",
        description: "Full system access and configuration",
        permissions: ["all"],
      },
      {
        id: "2",
        name: "Fleet Manager",
        description: "Manage vehicles, drivers, and approve jobs",
        permissions: [
          "manage_vehicles",
          "manage_drivers",
          "approve_jobs",
          "view_reports",
        ],
      },
      {
        id: "3",
        name: "Call Center",
        description: "Handle breakdown requests and dispatch technicians",
        permissions: [
          "view_breakdowns",
          "dispatch_technicians",
          "manage_technicians",
        ],
      },
    ]);
  };

  const initializeSettings = () => {
    setSettings([
      {
        id: "1",
        category: "General",
        name: "Company Name",
        value: "Fleet Management Solutions",
        description: "The name of your company",
        type: "text",
      },
      {
        id: "2",
        category: "General",
        name: "Default Location",
        value: "Johannesburg, South Africa",
        description: "Default location for new breakdowns",
        type: "text",
      },
      {
        id: "3",
        category: "Notifications",
        name: "Email Notifications",
        value: "true",
        description: "Enable email notifications for breakdowns",
        type: "boolean",
      },
      {
        id: "4",
        category: "Notifications",
        name: "SMS Notifications",
        value: "false",
        description: "Enable SMS notifications for urgent breakdowns",
        type: "boolean",
      },
      {
        id: "5",
        category: "System",
        name: "Auto-assign Technicians",
        value: "true",
        description: "Automatically assign nearest available technician",
        type: "boolean",
      },
      {
        id: "6",
        category: "System",
        name: "Breakdown Timeout",
        value: "30",
        description: "Minutes before escalating unassigned breakdowns",
        type: "number",
      },
    ]);
  };

  const resetAddUserForm = () => {
    setAddUserRole("");
    setNewUserEmail("");
    setNewUserPhone("");
    setDriverCode("");
    setDriverForm(emptyDriverForm);
    setDriverUploading(false);
  };

  const copyToClipboard = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(key);
      toast.success("Copied to clipboard");
      setTimeout(
        () => setCopiedField((current) => (current === key ? null : current)),
        1500,
      );
    } catch {
      toast.error("Failed to copy");
    }
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();

    if (loading) return; // Prevent double submission

    if (!addUserRole) {
      toast.error("Please select a role");
      return;
    }

    if (addUserRole === "driver" && driverUploading) {
      toast.error("Please wait for file uploads to finish");
      return;
    }

    setLoading(true);

    try {
      const payload =
        addUserRole === "driver"
          ? {
              role: addUserRole,
              email: driverForm.email_address,
              phone_number: driverForm.cell_number ?? "",
              driver_code: driverCode,
              driver: driverForm,
            }
          : {
              role: addUserRole,
              email: newUserEmail,
              phone_number: newUserPhone,
              driver_code: "",
            };

      const response = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error);
      }

      setCreatedCredentials(
        result.credentials ?? {
          email: payload.email,
          password: addUserRole === "driver" ? `M${driverCode}` : newUserPhone,
          role: addUserRole,
        },
      );
      toast.success("User created successfully");
      fetchKlavaUsers();
    } catch (error: any) {
      toast.error(error.message || "Failed to create user");
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateSetting = (settingId: string, newValue: string) => {
    setSettings((prev) =>
      prev.map((setting) =>
        setting.id === settingId ? { ...setting, value: newValue } : setting,
      ),
    );
    toast.success("Setting Updated");
  };

  const handleToggleUserStatus = (userId: string) => {
    setUsers((prev) =>
      prev.map((user) =>
        user.id === userId
          ? {
              ...user,
              status: user.status === "active" ? "inactive" : "active",
            }
          : user,
      ),
    );
  };

  const handleResetPassword = async (userId: string) => {
    setLoading(true);
    try {
      const response = await fetch("/api/users/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error);
      }

      toast.success("Password reset and credentials sent via email");
    } catch (error: any) {
      toast.error(error.message || "Failed to reset password");
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteAccount = async (userId: string, userEmail: string) => {
    if (
      !confirm(
        `Are you sure you want to delete the account for ${userEmail}? This action cannot be undone.`,
      )
    ) {
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/users", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error);
      }

      toast.success("Account deleted successfully");
      fetchKlavaUsers();
    } catch (error: any) {
      toast.error(error.message || "Failed to delete account");
    } finally {
      setLoading(false);
    }
  };

  const getRoleBadgeColor = (role: string) => {
    switch (role) {
      case "admin":
        return "bg-purple-100 text-purple-800";
      case "fleet manager":
        return "bg-blue-100 text-blue-800";
      case "call centre":
        return "bg-green-100 text-green-800";
      default:
        return "bg-gray-100 text-gray-800";
    }
  };

  const groupedSettings = settings.reduce(
    (acc, setting) => {
      if (!acc[setting.category]) {
        acc[setting.category] = [];
      }
      acc[setting.category].push(setting);
      return acc;
    },
    {} as Record<string, SystemSetting[]>,
  );

  return (
    <>
      <div className="flex-1 space-y-4 p-4 pt-6">
        <div className="flex items-center justify-between">
          <h2 className="text-3xl font-bold tracking-tight">
            Settings & Administration
          </h2>
        </div>

        <Tabs defaultValue="users" className="space-y-4">
          <TabsList>
            <TabsTrigger value="users">User Management</TabsTrigger>
            <TabsTrigger value="roles">Roles & Permissions</TabsTrigger>
          </TabsList>

          <TabsContent value="users" className="space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-semibold">User Management</h3>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  onClick={handleExportUsers}
                  disabled={exportingUsers}
                >
                  <Download className="h-4 w-4 mr-2" />
                  {exportingUsers ? "Exporting..." : "Export Excel"}
                </Button>
              <Dialog
                open={isAddUserOpen}
                onOpenChange={(open) => {
                  setIsAddUserOpen(open);
                  if (!open) {
                    setCreatedCredentials(null);
                    resetAddUserForm();
                  }
                }}
              >
                <DialogTrigger asChild>
                  <Button>
                    <Plus className="h-4 w-4 mr-2" />
                    Add User
                  </Button>
                </DialogTrigger>
                <DialogContent
                  className={
                    addUserRole === "driver"
                      ? "w-[95vw] sm:max-w-5xl min-h-[70vh] max-h-[92vh] overflow-y-auto"
                      : "w-[95vw] sm:max-w-2xl min-h-[60vh] max-h-[90vh] overflow-y-auto"
                  }
                >
                  <DialogHeader>
                    <DialogTitle>
                      {createdCredentials ? "User Created" : "Add New User"}
                    </DialogTitle>
                    <DialogDescription>
                      {createdCredentials
                        ? "Share these login details with the user before closing."
                        : "Create a new user account with appropriate role and permissions."}
                    </DialogDescription>
                  </DialogHeader>

                  {createdCredentials ? (
                    <div className="space-y-4">
                      <div className="rounded bg-green-50 p-3">
                        <p className="text-sm text-green-800 font-medium">
                          Account created successfully for{" "}
                          <span className="font-semibold">
                            {createdCredentials.role}
                          </span>
                          .
                        </p>
                      </div>

                      <div>
                        <Label>Email</Label>
                        <div className="flex gap-2 mt-1">
                          <Input
                            readOnly
                            value={createdCredentials.email}
                            className="font-mono"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() =>
                              copyToClipboard(createdCredentials.email, "email")
                            }
                          >
                            {copiedField === "email" ? (
                              <Check className="h-4 w-4" />
                            ) : (
                              <Copy className="h-4 w-4" />
                            )}
                          </Button>
                        </div>
                      </div>

                      <div>
                        <Label>Password</Label>
                        <div className="flex gap-2 mt-1">
                          <Input
                            readOnly
                            value={createdCredentials.password}
                            className="font-mono"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() =>
                              copyToClipboard(
                                createdCredentials.password,
                                "password"
                              )
                            }
                          >
                            {copiedField === "password" ? (
                              <Check className="h-4 w-4" />
                            ) : (
                              <Copy className="h-4 w-4" />
                            )}
                          </Button>
                        </div>
                      </div>

                      <div className="flex gap-2 pt-2">
                        <Button
                          type="button"
                          variant="outline"
                          className="flex-1"
                          onClick={() =>
                            copyToClipboard(
                              [
                                `Email: ${createdCredentials.email}`,
                                `Password: ${createdCredentials.password}`,
                              ].join("\n"),
                              "both"
                            )
                          }
                        >
                          {copiedField === "both" ? (
                            <Check className="h-4 w-4 mr-2" />
                          ) : (
                            <Copy className="h-4 w-4 mr-2" />
                          )}
                          Copy both
                        </Button>
                        <Button
                          type="button"
                          className="flex-1"
                          onClick={() => setIsAddUserOpen(false)}
                        >
                          Close
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <form onSubmit={handleAddUser} className="space-y-4">
                      <div>
                        <Label htmlFor="role">Role</Label>
                        <Select
                          name="role"
                          required
                          value={addUserRole}
                          onValueChange={setAddUserRole}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Select a role" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="fleet manager">
                              Fleet Manager
                            </SelectItem>
                            <SelectItem value="driver">Driver</SelectItem>
                            <SelectItem value="admin">
                              Administrator & Parts
                            </SelectItem>
                            <SelectItem value="CAll Centre">call centre</SelectItem>
                            <SelectItem value="Technician">Technician</SelectItem>
                            <SelectItem value="Supervisor">Supervisor</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      {addUserRole === "driver" ? (
                        <>
                          <div className="rounded-md border p-4">
                            <DriverFormFields
                              value={driverForm}
                              onChange={(field, value) =>
                                setDriverForm((prev) => ({
                                  ...prev,
                                  [field]: value,
                                }))
                              }
                              disabled={loading}
                              requireEmail
                              onUploadingChange={setDriverUploading}
                            />
                          </div>

                          <div>
                            <Label htmlFor="driver_code">Driver Code *</Label>
                            <Input
                              id="driver_code"
                              value={driverCode}
                              onChange={(e) => setDriverCode(e.target.value)}
                              placeholder="Enter driver code"
                              required
                              disabled={loading}
                            />
                            <p className="text-xs text-muted-foreground mt-1">
                              Initial password:{" "}
                              <span className="font-mono">
                                M{driverCode || "<driver code>"}
                              </span>
                            </p>
                          </div>
                        </>
                      ) : (
                        <>
                          <div>
                            <Label htmlFor="email">Email Address</Label>
                            <Input
                              id="email"
                              type="email"
                              value={newUserEmail}
                              onChange={(e) => setNewUserEmail(e.target.value)}
                              required
                              disabled={loading}
                            />
                          </div>
                          <div>
                            <Label htmlFor="phone">Phone Number</Label>
                            <Input
                              id="phone"
                              value={newUserPhone}
                              onChange={(e) => setNewUserPhone(e.target.value)}
                              required
                              disabled={loading}
                            />
                          </div>
                        </>
                      )}

                      <div className="bg-blue-50 p-3 rounded">
                        <p className="text-sm text-blue-800">
                          Company: Maysene (Auto-assigned)
                        </p>
                      </div>
                      <Button
                        type="submit"
                        className="w-full"
                        disabled={loading || driverUploading}
                      >
                        {loading && (
                          <svg
                            className="animate-spin -ml-1 mr-3 h-5 w-5 text-white"
                            xmlns="http://www.w3.org/2000/svg"
                            fill="none"
                            viewBox="0 0 24 24"
                          >
                            <circle
                              className="opacity-25"
                              cx="12"
                              cy="12"
                              r="10"
                              stroke="currentColor"
                              strokeWidth="4"
                            ></circle>
                            <path
                              className="opacity-75"
                              fill="currentColor"
                              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                            ></path>
                          </svg>
                        )}
                        {loading
                          ? "Creating..."
                          : addUserRole === "driver"
                            ? "Create Driver User"
                            : "Create User"}
                      </Button>
                    </form>
                  )}
                </DialogContent>
              </Dialog>
              </div>
            </div>

            <Card>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Email</TableHead>
                      <TableHead>Role</TableHead>
                      <TableHead>Company</TableHead>
                      <TableHead>Created</TableHead>
                      <TableHead>Last Login</TableHead>
                      <TableHead>Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loading ? (
                      <TableRow>
                        <TableCell colSpan={6} className="text-center py-8">
                          Loading Maysene users...
                        </TableCell>
                      </TableRow>
                    ) : users.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={6} className="text-center py-8">
                          No Maysene users found
                        </TableCell>
                      </TableRow>
                    ) : (
                      users.map((user) => (
                        <TableRow key={user.id}>
                          <TableCell className="font-medium">
                            {user.email}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant="outline"
                              className={getRoleBadgeColor(user.role)}
                            >
                              {user.role}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <Badge className="bg-blue-100 text-blue-800">
                              {user.company}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            {new Date(user.created_at).toLocaleDateString()}
                          </TableCell>
                          <TableCell>
                            {user.last_sign_in_at
                              ? new Date(user.last_sign_in_at).toLocaleString()
                              : "Never"}
                          </TableCell>
                          <TableCell>
                            <div className="flex gap-2">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleResetPassword(user.id)}
                                disabled={loading}
                              >
                                <Key className="h-4 w-4 mr-2" />
                                Reset
                              </Button>
                              {/* <Button
                                                                variant="outline"
                                                                size="sm"
                                                                onClick={() => handleDeleteAccount(user.id, user.email)}
                                                                disabled={loading}
                                                                className="text-red-600 hover:text-red-700 hover:bg-red-50"
                                                            >
                                                                <Trash2 className="h-4 w-4 mr-2" />
                                                                Delete
                                                            </Button> */}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="roles" className="space-y-4">
            <h3 className="text-lg font-semibold">Roles & Permissions</h3>
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {roles.map((role) => (
                <Card key={role.id}>
                  <CardHeader>
                    <div className="flex justify-between items-start">
                      <div>
                        <CardTitle className="text-lg">{role.name}</CardTitle>
                        <CardDescription>{role.description}</CardDescription>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setSelectedRole(role);
                          setIsEditRoleOpen(true);
                        }}
                      >
                        <Edit className="h-4 w-4" />
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-2">
                      <h4 className="font-semibold text-sm">Permissions:</h4>
                      <div className="flex flex-wrap gap-1">
                        {role.permissions.map((permission) => (
                          <Badge
                            key={permission}
                            variant="secondary"
                            className="text-xs"
                          >
                            {permission.replace("_", " ")}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </>
  );
}
