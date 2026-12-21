'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { errorMessage } from '@/lib/api/client';
import { addressesApi } from '@/lib/api/addresses';
import type { AddressResponse, CreateAddressInput, UpdateAddressInput } from '@markethub/contracts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';

async function fetchAddresses(): Promise<AddressResponse[]> {
  const res = await addressesApi.list();
  return res.items;
}

async function createAddress(input: CreateAddressInput): Promise<AddressResponse> {
  const res = await addressesApi.create(input);
  return res.address;
}

async function updateAddress(id: string, input: UpdateAddressInput): Promise<AddressResponse> {
  const res = await addressesApi.update(id, input);
  return res.address;
}

async function deleteAddress(id: string): Promise<void> {
  await addressesApi.remove(id);
}

function AddressForm({
  address,
  onClose,
}: {
  address?: AddressResponse;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const isEditing = !!address;
  const [isOpen, setIsOpen] = useState(true);

  const [formData, setFormData] = useState<CreateAddressInput>({
    label: address?.label ?? undefined,
    recipientName: address?.recipientName ?? '',
    phone: address?.phone ?? '',
    line1: address?.line1 ?? '',
    line2: address?.line2 ?? undefined,
    city: address?.city ?? '',
    province: address?.province ?? '',
    postalCode: address?.postalCode ?? undefined,
    country: address?.country ?? 'PK',
    isDefault: address?.isDefault ?? false,
  });

  const mutation = useMutation({
    mutationFn: () => (isEditing ? updateAddress(address!.id, formData) : createAddress(formData)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['addresses'] });
      onClose();
      setIsOpen(false);
    },
  });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? (e.target as HTMLInputElement).checked : value,
    }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    mutation.mutate();
  };

  const handleCancel = () => {
    onClose();
    setIsOpen(false);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
      <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-lg">
        <h2 className="text-xl font-semibold mb-4">{isEditing ? 'Edit address' : 'Add new address'}</h2>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="label">Label (optional)</Label>
              <Input
                id="label"
                name="label"
                value={formData.label ?? ''}
                onChange={handleChange}
                placeholder="Home, Work, etc."
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="isDefault">Default address</Label>
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="isDefault"
                  name="isDefault"
                  checked={formData.isDefault}
                  onChange={handleChange}
                  className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                />
              </div>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="recipientName">Recipient name</Label>
            <Input id="recipientName" name="recipientName" value={formData.recipientName} onChange={handleChange} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="phone">Phone</Label>
            <Input id="phone" name="phone" value={formData.phone} onChange={handleChange} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="line1">Address line 1</Label>
            <Input id="line1" name="line1" value={formData.line1} onChange={handleChange} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="line2">Address line 2 (optional)</Label>
            <Input id="line2" name="line2" value={formData.line2 ?? ''} onChange={handleChange} />
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="city">City</Label>
              <Input id="city" name="city" value={formData.city} onChange={handleChange} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="province">Province</Label>
              <Input id="province" name="province" value={formData.province} onChange={handleChange} required />
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="postalCode">Postal code (optional)</Label>
              <Input id="postalCode" name="postalCode" value={formData.postalCode ?? ''} onChange={handleChange} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="country">Country</Label>
              <select id="country" name="country" value={formData.country} onChange={handleChange} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50">
                <option value="PK">Pakistan</option>
              </select>
            </div>
          </div>
          {mutation.isError && (
            <p className="text-sm text-destructive" role="alert">
              {errorMessage(mutation.error)}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-4">
            <Button type="button" variant="outline" onClick={handleCancel}>Cancel</Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? 'Saving...' : isEditing ? 'Save changes' : 'Add address'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function AddressesPage() {
  const queryClient = useQueryClient();
  const { data: addresses, isLoading, error, refetch } = useQuery({
    queryKey: ['addresses'],
    queryFn: fetchAddresses,
  });

  const [showForm, setShowForm] = useState(false);
  const [editingAddress, setEditingAddress] = useState<AddressResponse | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleDelete(id: string) {
    if (!confirm('Are you sure you want to delete this address?')) return;
    setDeleteError(null);
    try {
      await deleteAddress(id);
      await queryClient.invalidateQueries({ queryKey: ['addresses'] });
    } catch (err) {
      setDeleteError(errorMessage(err));
    }
  }

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-3xl px-6 py-10">
        <div className="space-y-4">
          <div className="animate-pulse space-y-4">
            <div className="h-8 bg-muted rounded w-1/4" />
            <div className="h-32 bg-muted rounded" />
            <div className="h-32 bg-muted rounded" />
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    const e = error as { status?: number };
    if (e.status === 401) {
      return (
        <div className="mx-auto w-full max-w-3xl px-6 py-10">
          <Card>
            <CardContent className="space-y-4 py-8 text-center">
              <p className="text-sm text-muted-foreground">
                Sign in to manage your saved addresses.
              </p>
              <Button
                onClick={() => {
                  window.location.href = '/login?next=%2Faccount%2Faddresses';
                }}
              >
                Sign in
              </Button>
            </CardContent>
          </Card>
        </div>
      );
    }
    return (
      <div className="mx-auto w-full max-w-3xl px-6 py-10">
        <div className="text-destructive" role="alert">
          Failed to load addresses. Please try again.
        </div>
        <Button type="button" variant="outline" className="mt-3" onClick={() => { void refetch(); }}>
          Try again
        </Button>
      </div>
    );
  }

  const handleAddAddress = () => {
    setEditingAddress(null);
    setShowForm(true);
  };

  const handleEditAddress = (address: AddressResponse) => {
    setEditingAddress(address);
    setShowForm(true);
  };

  const handleCloseForm = () => {
    setShowForm(false);
    setEditingAddress(null);
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-6 py-10">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">My addresses</h1>
        <Button onClick={handleAddAddress}>Add address</Button>
      </div>

      {deleteError && (
        <p className="mb-4 text-sm text-destructive" role="alert">
          {deleteError}
        </p>
      )}

      {addresses && addresses.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <p className="text-muted-foreground mb-4">You have no saved addresses.</p>
            <Button onClick={handleAddAddress}>Add your first address</Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {addresses?.map((address) => (
            <Card key={address.id}>
              <CardContent className="pt-6">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-2">
                      <span className="font-medium">{address.recipientName}</span>
                      {address.label && <Badge variant="secondary">{address.label}</Badge>}
                      {address.isDefault && <Badge variant="default">Default</Badge>}
                    </div>
                    <p className="text-sm text-muted-foreground">{address.phone}</p>
                    <p className="text-sm text-muted-foreground">
                      {address.line1}
                      {address.line2 && `, ${address.line2}`}
                      <br />
                      {address.city}, {address.province} {address.postalCode ? ` ${address.postalCode}` : ''}
                      <br />
                      {address.country}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" onClick={() => handleEditAddress(address)}>Edit</Button>
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => { void handleDelete(address.id); }}
                    >
                      Delete
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {showForm && (
        <AddressForm address={editingAddress ?? undefined} onClose={handleCloseForm} />
      )}
    </div>
  );
}