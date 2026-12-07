'use client'

import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { toast } from 'sonner'
import { uploadDriverFile } from '@/lib/utils/driver-uploads'

export type DriverFormValues = {
  first_name: string
  surname: string
  id_or_passport_number: string
  id_or_passport_document?: string | null
  email_address?: string | null
  cell_number?: string | null
  sa_issued?: boolean
  work_permit_upload?: string | null
  license_number?: string | null
  license_expiry_date?: string | null
  license_code?: string | null
  driver_restriction_code?: string | null
  vehicle_restriction_code?: string | null
  front_of_driver_pic?: string | null
  rear_of_driver_pic?: string | null
  professional_driving_permit?: boolean
  pdp_expiry_date?: string | null
}

export const emptyDriverForm: DriverFormValues = {
  first_name: '',
  surname: '',
  id_or_passport_number: '',
  id_or_passport_document: null,
  email_address: null,
  cell_number: null,
  sa_issued: false,
  work_permit_upload: null,
  license_number: null,
  license_expiry_date: null,
  license_code: null,
  driver_restriction_code: null,
  vehicle_restriction_code: null,
  front_of_driver_pic: null,
  rear_of_driver_pic: null,
  professional_driving_permit: false,
  pdp_expiry_date: null,
}

type DriverFormFieldsProps = {
  value: DriverFormValues
  onChange: (field: keyof DriverFormValues, value: any) => void
  disabled?: boolean
  /** When true the email address is required (needed for account creation). */
  requireEmail?: boolean
  /** Notified while a document/image is uploading. */
  onUploadingChange?: (uploading: boolean, field: string | null) => void
}

export function DriverFormFields({
  value,
  onChange,
  disabled = false,
  requireEmail = false,
  onUploadingChange,
}: DriverFormFieldsProps) {
  const [uploadingField, setUploadingField] = useState<string | null>(null)

  const setUploading = (field: string | null) => {
    setUploadingField(field)
    onUploadingChange?.(field !== null, field)
  }

  const handleFileChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
    field: keyof DriverFormValues,
    folder: string
  ) => {
    const file = event.target.files?.[0]
    if (!file) return

    const maxSizeMB = 10
    if (file.size > maxSizeMB * 1024 * 1024) {
      toast.error(`File is too large (max ${maxSizeMB}MB)`)
      event.target.value = ''
      return
    }

    setUploading(field as string)
    try {
      const url = await uploadDriverFile(file, folder)
      onChange(field, url)
      toast.success('Uploaded successfully')
    } catch (error) {
      console.error('Driver file upload error:', error)
      toast.error('Failed to upload file')
    } finally {
      setUploading(null)
    }
  }

  return (
    <div className="space-y-6">
      {/* Personal Information */}
      <div className="space-y-4">
        <h3 className="text-lg font-semibold text-gray-900">
          Personal Information
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <Label htmlFor="first_name">First Name *</Label>
            <Input
              id="first_name"
              value={value.first_name}
              onChange={(e) => onChange('first_name', e.target.value)}
              disabled={disabled}
              required
            />
          </div>

          <div>
            <Label htmlFor="surname">Surname *</Label>
            <Input
              id="surname"
              value={value.surname}
              onChange={(e) => onChange('surname', e.target.value)}
              disabled={disabled}
              required
            />
          </div>

          <div>
            <Label htmlFor="id_or_passport_number">ID/Passport Number *</Label>
            <Input
              id="id_or_passport_number"
              value={value.id_or_passport_number}
              onChange={(e) => onChange('id_or_passport_number', e.target.value)}
              disabled={disabled}
              required
            />
          </div>

          <div>
            <Label htmlFor="id_or_passport_document">ID/Passport Document</Label>
            <Input
              id="id_or_passport_document"
              value={value.id_or_passport_document ?? ''}
              onChange={(e) =>
                onChange('id_or_passport_document', e.target.value)
              }
              placeholder="Optional"
              disabled={disabled}
            />
          </div>

          <div>
            <Label htmlFor="email_address">
              Email Address{requireEmail ? ' *' : ''}
            </Label>
            <Input
              id="email_address"
              type="email"
              value={value.email_address ?? ''}
              onChange={(e) => onChange('email_address', e.target.value)}
              disabled={disabled}
              required={requireEmail}
            />
          </div>

          <div>
            <Label htmlFor="cell_number">Cell Number</Label>
            <Input
              id="cell_number"
              value={value.cell_number ?? ''}
              onChange={(e) => onChange('cell_number', e.target.value)}
              disabled={disabled}
            />
          </div>
        </div>
      </div>

      {/* License Information */}
      <div className="space-y-4">
        <h3 className="text-lg font-semibold text-gray-900">
          License Information
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex items-center space-x-2">
            <Switch
              id="sa_issued"
              checked={!!value.sa_issued}
              onCheckedChange={(checked) => onChange('sa_issued', checked)}
              disabled={disabled}
            />
            <Label htmlFor="sa_issued">SA Issued License</Label>
          </div>

          <div>
            <Label htmlFor="work_permit_upload">
              Work Permit (PDF / DOC / Image)
            </Label>
            <Input
              id="work_permit_upload"
              type="file"
              accept=".pdf,.doc,.docx,image/*"
              onChange={(e) =>
                handleFileChange(e, 'work_permit_upload', 'files/driver')
              }
              disabled={disabled || uploadingField !== null}
            />
            {value.work_permit_upload ? (
              <div className="mt-2">
                <a
                  href={value.work_permit_upload}
                  target="_blank"
                  rel="noreferrer"
                  className="text-blue-600 hover:underline"
                >
                  📄 View uploaded work permit
                </a>
              </div>
            ) : null}
          </div>

          <div>
            <Label htmlFor="license_number">License Number</Label>
            <Input
              id="license_number"
              value={value.license_number ?? ''}
              onChange={(e) => onChange('license_number', e.target.value)}
              disabled={disabled}
            />
          </div>

          <div>
            <Label htmlFor="license_expiry_date">License Expiry Date</Label>
            <Input
              id="license_expiry_date"
              type="date"
              value={value.license_expiry_date ?? ''}
              onChange={(e) => onChange('license_expiry_date', e.target.value)}
              disabled={disabled}
            />
          </div>

          <div>
            <Label htmlFor="license_code">License Code</Label>
            <Select
              value={value.license_code ?? ''}
              onValueChange={(v) => onChange('license_code', v)}
              disabled={disabled}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select license code" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="A1">A1 - Motorcycle</SelectItem>
                <SelectItem value="A">A - Motorcycle</SelectItem>
                <SelectItem value="B">B - Light Motor Vehicle</SelectItem>
                <SelectItem value="C1">
                  C1 - Light Commercial Vehicle
                </SelectItem>
                <SelectItem value="C">
                  C - Heavy Commercial Vehicle
                </SelectItem>
                <SelectItem value="EB">
                  EB - Heavy Commercial Vehicle with Trailer
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label htmlFor="driver_restriction_code">
              Driver Restriction Code
            </Label>
            <Input
              id="driver_restriction_code"
              value={value.driver_restriction_code ?? ''}
              onChange={(e) =>
                onChange('driver_restriction_code', e.target.value)
              }
              disabled={disabled}
            />
          </div>

          <div>
            <Label htmlFor="vehicle_restriction_code">
              Vehicle Restriction Code
            </Label>
            <Input
              id="vehicle_restriction_code"
              value={value.vehicle_restriction_code ?? ''}
              onChange={(e) =>
                onChange('vehicle_restriction_code', e.target.value)
              }
              disabled={disabled}
            />
          </div>

          <div>
            <Label htmlFor="front_of_driver_pic">
              Front of Driver License (image)
            </Label>
            <Input
              id="front_of_driver_pic"
              type="file"
              accept="image/*"
              onChange={(e) =>
                handleFileChange(e, 'front_of_driver_pic', 'images/drivers')
              }
              disabled={disabled || uploadingField !== null}
            />
            {value.front_of_driver_pic ? (
              <img
                src={value.front_of_driver_pic}
                alt="front"
                className="mt-2 w-40 rounded-lg border"
              />
            ) : null}
          </div>

          <div>
            <Label htmlFor="rear_of_driver_pic">
              Rear of Driver License (image)
            </Label>
            <Input
              id="rear_of_driver_pic"
              type="file"
              accept="image/*"
              onChange={(e) =>
                handleFileChange(e, 'rear_of_driver_pic', 'images/drivers')
              }
              disabled={disabled || uploadingField !== null}
            />
            {value.rear_of_driver_pic ? (
              <img
                src={value.rear_of_driver_pic}
                alt="rear"
                className="mt-2 w-40 rounded-lg border"
              />
            ) : null}
          </div>
        </div>
      </div>

      {/* Professional Driving Permit */}
      <div className="space-y-4">
        <h3 className="text-lg font-semibold text-gray-900">
          Professional Driving Permit
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex items-center space-x-2">
            <Switch
              id="professional_driving_permit"
              checked={!!value.professional_driving_permit}
              onCheckedChange={(checked) =>
                onChange('professional_driving_permit', checked)
              }
              disabled={disabled}
            />
            <Label htmlFor="professional_driving_permit">
              Has Professional Driving Permit
            </Label>
          </div>

          <div>
            <Label htmlFor="pdp_expiry_date">PDP Expiry Date</Label>
            <Input
              id="pdp_expiry_date"
              type="date"
              value={value.pdp_expiry_date ?? ''}
              onChange={(e) => onChange('pdp_expiry_date', e.target.value)}
              disabled={disabled}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
