import { Transaction, TransactionInput } from './types';
import { UTXOPoolManager } from './utxo-pool';
import { verify } from './utils/crypto';
import {
  ValidationResult,
  ValidationError,
  VALIDATION_ERRORS,
  createValidationError
} from './errors';

export class TransactionValidator {
  constructor(private utxoPool: UTXOPoolManager) {}

  /**
   * Validate a transaction
   * @param {Transaction} transaction - The transaction to validate
   * @returns {ValidationResult} The validation result
   */
  validateTransaction(transaction: Transaction): ValidationResult {
    const errors: ValidationError[] = [];

    // Check for zero or negative amounts in outputs
    transaction.outputs.forEach((output, index) => {
      if (output.amount <= 0) {
        errors.push(
          createValidationError(
            VALIDATION_ERRORS.NEGATIVE_AMOUNT,
            `Output ${index} has invalid amount: ${output.amount}`,
            { outputIndex: index, amount: output.amount }
          )
        );
      }
    });

    // Check that all inputs refer to existing UTXOs
    transaction.inputs.forEach((input: TransactionInput) => {
      if (this.utxoPool.getUTXO(input.utxoId.txId, input.utxoId.outputIndex) === null) {
        errors.push(
          createValidationError(
            VALIDATION_ERRORS.UTXO_NOT_FOUND,
            `Input UTXO ${input.utxoId.txId}:${input.utxoId.outputIndex} is not found`,
            { input }
          )
        );
      }
    });

    // Check for double spending within the same transaction
    const usedUTXOs = new Set<string>();
    transaction.inputs.forEach((input: TransactionInput) => {
      const utxoKey = `${input.utxoId.txId}:${input.utxoId.outputIndex}`;
      if (usedUTXOs.has(utxoKey)) {
        errors.push(
          createValidationError(
            VALIDATION_ERRORS.DOUBLE_SPENDING,
            `UTXO ${utxoKey} is used multiple times in the same transaction`,
            { utxoId: input.utxoId }
          )
        );
      } else {
        usedUTXOs.add(utxoKey);
      }
    });

    // Validate signatures
    transaction.inputs.forEach((input: TransactionInput) => {
      if (
        !verify(this.createTransactionDataForSigning_(transaction), input.signature, input.owner)
      ) {
        errors.push(
          createValidationError(VALIDATION_ERRORS.INVALID_SIGNATURE, 'Invalid signature', {
            signature: input.signature,
            owner: input.owner
          })
        );
      }
    });

    // Check if total input amount equals total output amount
    let totalInputAmount = 0;
    transaction.inputs.forEach((input: TransactionInput) => {
      const utxo = this.utxoPool.getUTXO(input.utxoId.txId, input.utxoId.outputIndex);
      if (utxo) {
        totalInputAmount += utxo.amount;
      }
    });

    const totalOutputAmount = transaction.outputs.reduce((sum, output) => sum + output.amount, 0);

    if (totalInputAmount !== totalOutputAmount) {
      errors.push(
        createValidationError(
          VALIDATION_ERRORS.AMOUNT_MISMATCH,
          `Total input amount (${totalInputAmount}) does not equal total output amount (${totalOutputAmount})`,
          { totalInputAmount, totalOutputAmount }
        )
      );
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }

  /**
   * Create a deterministic string representation of the transaction for signing
   * This excludes the signatures to prevent circular dependencies
   * @param {Transaction} transaction - The transaction to create a data for signing
   * @returns {string} The string representation of the transaction for signing
   */
  private createTransactionDataForSigning_(transaction: Transaction): string {
    const unsignedTx = {
      id: transaction.id,
      inputs: transaction.inputs.map(input => ({
        utxoId: input.utxoId,
        owner: input.owner
      })),
      outputs: transaction.outputs,
      timestamp: transaction.timestamp
    };

    return JSON.stringify(unsignedTx);
  }
}
