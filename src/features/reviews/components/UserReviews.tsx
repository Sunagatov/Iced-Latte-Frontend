'use client'

import useSWR from 'swr'
import { apiGetUserReviews } from '@/features/reviews/api'
import Review from '@/features/reviews/components/Review'
import Loader from '@/shared/ui/Loader'
import Link from 'next/link'
import { ROUTES } from '@/shared/config/routes'
import { RiStarLine } from 'react-icons/ri'
import { useAuthStore } from '@/features/auth/public'
import { useAccountScopeKey } from '@/features/auth/accountScope'

export default function UserReviews() {
  const account = useAccountScopeKey()
  const authenticated = useAuthStore((state) => state.status === 'authenticated' && !!state.userData)
  const {
    data: reviews,
    isLoading,
    error,
  } = useSWR(authenticated ? ['/users/reviews', account] : null, apiGetUserReviews)

  if (isLoading)
    return (
      <div className="flex justify-center py-12">
        <Loader />
      </div>
    )

  if (error)
    return (
      <p className="text-negative py-8 text-center text-sm">
        Failed to load reviews. Please try again.
      </p>
    )

  if (!reviews?.length)
    return (
      <div className="flex flex-col items-center gap-3 py-12 text-center">
        <RiStarLine className="text-disabled h-10 w-10" />
        <p className="text-secondary text-sm font-medium">
          You haven&apos;t written any reviews yet.
        </p>
        <Link
          href="/"
          className="text-brand text-sm font-medium hover:underline"
        >
          Browse products
        </Link>
      </div>
    )

  return (
    <ul className="flex flex-col gap-3">
      {reviews.map((review) => (
        <li
          key={review.productReviewId}
          className="border-primary/60 rounded-2xl border bg-white p-5 shadow-sm"
        >
          <div className="mb-3">
            <Link
              prefetch={false}
              href={ROUTES.product(review.productId)}
              className="text-brand text-xs font-medium hover:underline"
            >
              View product →
            </Link>
          </div>
          <Review
            isUserReview={false}
            review={review}
            allowVoting={false}
            allowDelete={false}
          />
        </li>
      ))}
    </ul>
  )
}
