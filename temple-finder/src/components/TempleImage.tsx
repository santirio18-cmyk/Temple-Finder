import { useEffect, useRef, useState } from 'react'
import fallbackImage from '../assets/temples/temple1.jpg'
import { isStableTempleImage, type TemplePhotoInput } from '../services/templePhotoService'

type TempleImageProps = {
  temple: TemplePhotoInput
  alt: string
  className?: string
}

function photoApiUrl(temple: TemplePhotoInput) {
  const params = new URLSearchParams({
    name: temple.name,
    address: [temple.address, temple.city].filter(Boolean).join(', '),
  })
  return `/api/temple-photo?${params}`
}

export default function TempleImage({ temple, alt, className }: TempleImageProps) {
  const stableSrc = isStableTempleImage(temple.image) ? temple.image : undefined
  const [src, setSrc] = useState(stableSrc || fallbackImage)
  const [visible, setVisible] = useState(Boolean(stableSrc))
  const imgRef = useRef<HTMLImageElement | null>(null)

  useEffect(() => {
    if (stableSrc) {
      setSrc(stableSrc)
      setVisible(true)
      return
    }
    const node = imgRef.current
    if (!node) return
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true)
          observer.disconnect()
        }
      },
      { rootMargin: '240px' }
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [stableSrc])

  useEffect(() => {
    if (stableSrc || !visible) return
    setSrc(photoApiUrl(temple))
  }, [stableSrc, visible, temple.name, temple.address, temple.city])

  return (
    <img
      ref={imgRef}
      src={src}
      alt={alt}
      className={className}
      loading="lazy"
      onError={() => {
        if (src !== fallbackImage) setSrc(fallbackImage)
      }}
    />
  )
}
