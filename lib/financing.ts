import { z } from 'zod'
import type { Position } from './finance'

const cents = (value:number) => Math.round(value*100)
const moneyValue=z.number({error:'Informe um valor válido, como 1.250,50.'}).finite('Informe um valor finito.').min(0,'Informe um valor positivo.').max(999999999,'Valor muito alto.')
  .refine(value=>Math.abs(cents(value)/100-value)<0.0000001,'Use no máximo duas casas decimais.')
const validDate=z.string({error:'Informe uma data válida.'}).regex(/^\d{4}-\d{2}-\d{2}$/,'Informe uma data válida.').refine(value=>{
  const date=new Date(`${value}T00:00:00Z`)
  return Number(value.slice(0,4))>=1000 && !Number.isNaN(date.getTime()) && date.toISOString().slice(0,10)===value
},'Informe uma data válida.')

/** Active financing data entered by the user; settlement is a separate action. */
export const financingSchema=z.object({
  id:z.string({error:'Financiamento inválido.'}).trim().min(1,'Financiamento inválido.').max(191,'Financiamento inválido.').refine(value=>!value.startsWith('bank:'),'Financiamento inválido.').optional(),
  name:z.string({error:'Informe o nome do financiamento.'}).trim().min(1,'Informe o nome do financiamento.').max(150,'Nome muito longo.'),
  kind:z.enum(['loan','installment'],{error:'Selecione o tipo de financiamento.'}),
  amount:moneyValue.refine(value=>value>0,'Informe o saldo devedor atual.'),
  payment:moneyValue.refine(value=>value>0,'Informe o valor da parcela mensal.'),
  remaining:z.number({error:'Informe um número inteiro de parcelas.'}).finite('Informe um número finito de parcelas.').int('Informe um número inteiro de parcelas.').min(1,'Informe as parcelas restantes.').max(1200,'Número de parcelas muito alto.'),
  dueDate:validDate,
  payoff:moneyValue.nullable(),
})
export type FinancingInput=z.infer<typeof financingSchema>

export function isFinancingPosition(position:Position):boolean {
  return position.source!=='belvo' && (position.kind==='loan' || position.kind==='installment')
}

/** Nominal totals of entered data, without inferring interest or amortization. */
export function summarizeFinancings(positions:readonly Position[]) {
  const records=positions.filter(isFinancingPosition)
  const active=records.filter(record=>Number.isFinite(record.amount) && record.amount>0)
  const safeCents=(value:number)=>Number.isFinite(value) && value>0?cents(value):0
  return {
    activeCount:active.length,
    paidCount:records.filter(record=>record.amount===0).length,
    balance:active.reduce((total,record)=>total+safeCents(record.amount),0)/100,
    monthlyPayment:active.reduce((total,record)=>total+safeCents(record.payment),0)/100,
    scheduledTotal:active.reduce((total,record)=>total+safeCents(record.payment)*(Number.isInteger(record.remaining) && record.remaining>0?record.remaining:0),0)/100,
  }
}
