import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireSession } from '@/lib/api-auth'
import { readPanoramaResource } from '@/lib/panorama'

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const parsed = new Date(value)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
})
const filterSchema = z.object({
  resource: z.enum(['connections','accounts','owners','transactions','bills']),
  start_date: date.optional(), end_date: date.optional(),
  page_size: z.coerce.number().int().min(1).max(50).optional(),
  cursor: z.string().min(1).max(4096).optional(),
}).refine(value => !value.start_date || !value.end_date || value.start_date <= value.end_date)
const headers = { 'Cache-Control': 'no-store' }

export async function GET(request: NextRequest) {
  const {session,error} = await requireSession()
  if (error) return error
  const query = request.nextUrl.searchParams
  const filters = filterSchema.safeParse(Object.fromEntries(
    ['resource','start_date','end_date','page_size','cursor'].flatMap(key => query.has(key) ? [[key,query.get(key)]] : [])
  ))
  if (!filters.success) return NextResponse.json({error:'Recurso ou filtros de consulta inválidos.'},{status:400,headers})
  const {resource,start_date,end_date,page_size,cursor} = filters.data
  const args: Record<string,unknown> = { page_size: page_size ?? 20 }
  if (cursor) args.cursor = cursor
  if (resource === 'transactions') {
    if (start_date) args.start_date = start_date
    if (end_date) args.end_date = end_date
  } else if (resource === 'bills') {
    if (start_date) args.due_date_from = start_date
    if (end_date) args.due_date_to = end_date
  }
  try {
    const data = await readPanoramaResource((session!.user as {id:string}).id,resource,args)
    return NextResponse.json({resource,data},{headers})
  } catch {
    return NextResponse.json({error:'Não foi possível consultar os dados da Belvo. Verifique a autorização e tente novamente.'},{status:502,headers})
  }
}
