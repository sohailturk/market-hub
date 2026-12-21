export function presentMerchant(merchant: unknown) {
  return {
    id: (merchant as { id: string }).id,
    slug: (merchant as { slug: string }).slug,
    name: (merchant as { name: string }).name,
    description: (merchant as { description: string | null }).description,
    logoFileId: (merchant as { logoFileId: string | null }).logoFileId,
    status: (merchant as { status: string }).status,
    commissionBps: (merchant as { commissionBps: number }).commissionBps,
    contactEmail: (merchant as { contactEmail: string }).contactEmail,
    contactPhone: (merchant as { contactPhone: string }).contactPhone,
    reviewedBy: (merchant as { reviewedBy: string | null }).reviewedBy,
    reviewedAt: (merchant as { reviewedAt: Date | null }).reviewedAt
      ? (merchant as { reviewedAt: Date }).reviewedAt.toISOString()
      : null,
    rejectionReason: (merchant as { rejectionReason: string | null }).rejectionReason,
    createdAt: (merchant as { createdAt: Date }).createdAt.toISOString(),
    updatedAt: (merchant as { updatedAt: Date }).updatedAt.toISOString(),
  };
}

export function presentMerchantMember(member: unknown) {
  return {
    id: (member as { id: string }).id,
    merchantId: (member as { merchantId: string }).merchantId,
    userId: (member as { userId: string }).userId,
    role: (member as { role: string }).role,
    user: (member as { user?: { id: string; email: string; fullName: string } }).user
      ? {
          id: (member as { user: { id: string } }).user.id,
          email: (member as { user: { email: string } }).user.email,
          fullName: (member as { user: { fullName: string } }).user.fullName,
        }
      : null,
    createdAt: (member as { createdAt: Date }).createdAt.toISOString(),
    updatedAt: (member as { updatedAt: Date }).updatedAt.toISOString(),
  };
}
