const DeviceModel = require('../models/deviceModel');
const ActivityModel = require('../models/activityModel');

const DeviceController = {
  async listDevices(req, res, next) {
    try {
      const [myDevices, onlinePeers] = await Promise.all([
        DeviceModel.listByUser(req.user.id),
        DeviceModel.listOnlineDevices(req.user.id)
      ]);

      return res.json({
        success: true,
        devices: myDevices,
        onlinePeers
      });
    } catch (err) {
      return next(err);
    }
  },

  async createDevice(req, res, next) {
    try {
      const { deviceName, platform } = req.body;
      const device = await DeviceModel.create({
        userId: req.user.id,
        deviceName,
        platform: platform || 'Web Browser',
        status: 'online'
      });

      await ActivityModel.log({
        userId: req.user.id,
        activityType: 'DEVICE_REGISTERED',
        description: `Registered device "${device.device_name}" with Remote ID ${device.remote_id}`,
        ipAddress: req.ip
      });

      return res.status(201).json({
        success: true,
        message: 'Device registered with a unique Remote ID.',
        device
      });
    } catch (err) {
      return next(err);
    }
  },

  async updateDeviceStatus(req, res, next) {
    try {
      const id = Number(req.params.id);
      const { status } = req.body;
      const existing = await DeviceModel.findById(id);
      if (!existing || existing.user_id !== req.user.id) {
        return res.status(404).json({
          success: false,
          message: 'Device not found.'
        });
      }

      const updated = await DeviceModel.updateStatus(id, status);
      return res.json({
        success: true,
        device: updated
      });
    } catch (err) {
      return next(err);
    }
  },

  async deleteDevice(req, res, next) {
    try {
      const id = Number(req.params.id);
      const existing = await DeviceModel.findById(id);
      if (!existing || existing.user_id !== req.user.id) {
        return res.status(404).json({
          success: false,
          message: 'Device not found.'
        });
      }

      await DeviceModel.deleteByIdAndUser(id, req.user.id);

      await ActivityModel.log({
        userId: req.user.id,
        activityType: 'DEVICE_REMOVED',
        description: `Removed device "${existing.device_name}" (${existing.remote_id})`,
        ipAddress: req.ip
      });

      return res.json({
        success: true,
        message: 'Device removed successfully.'
      });
    } catch (err) {
      return next(err);
    }
  }
};

module.exports = DeviceController;
